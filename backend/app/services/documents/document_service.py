"""Transactional composite save for documents.

A document edit touches three stores that cannot share one transaction: the
metadata/link rows, the file rows, and the bytes on disk. Files are uploaded to
a staging area first (streamed, memory-bounded — see ``store_document_upload``),
which writes the bytes to their final media location and records a
:class:`DocumentUpload` row. The composite save then applies everything as one
unit with explicit ordering, so a failure can never destroy the previously
valid document or leak files:

  1. Validate everything (links, ownership, quota) with nothing mutated, and
     resolve it into a typed :class:`~app.services.documents.document_save_plan.
     DocumentSavePlan` (see that module).
  2. In one transaction: upsert the document, replace member links, attach the
     staged uploads (turning each into a ``DocumentFile`` and consuming its
     ``DocumentUpload`` row), remove/rename files, and record the activity.
  3. Only after the commit succeeds move the now-unreferenced old bytes to the
     trash (each removal can be undone from the activity log); if the commit
     fails, the transaction rolls back — the staged uploads stay on disk
     (referenced by their ``DocumentUpload`` rows) for a retry or the reaper,
     and the old files are untouched.

Every change is keyed by a client-supplied id, so replaying the same request is
a no-op — retries are idempotent.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.base import utcnow_iso
from app.models import (
    ContentType,
    Document,
    DocumentFile,
    DocumentFileText,
    DocumentMemberLink,
    DocumentUpload,
    MemberFieldCitation,
    Workspace,
)
from app.models.user import User
from app.schemas.content import DocumentSave
from app.services.activity.activity import (
    document_file_delete_snapshot,
    record_activity,
)
from app.services.documents.content_links import replace_member_links
from app.services.documents.document_save_plan import (
    DocumentSavePlan,
    build_save_plan,
    external_link_url,
)
from app.services.event_bus import publish_workspace_event
from app.services.media.storage import delete_media, trash_media
from app.services.provenance import origin_section
from app.services.unit_of_work import UnitOfWork
from app.services.workspaces.visibility import WorkspaceAccessContext

# The domain gate documents share with the rest of the "sources" surface.
DOMAIN = "sources"

__all__ = [
    "delete_document_file",
    "external_link_url",
    "prune_stale_uploads",
    "save_document",
]

# How long a staged upload may sit unclaimed before it is eligible for reaping.
# Generous enough to cover a slow multi-file upload session, short enough that
# an abandoned dialog does not tie up quota for long.
STALE_UPLOAD_TTL_SECONDS = 6 * 60 * 60


def prune_stale_uploads(db: Session, tree: Workspace) -> None:
    """Delete this tree's staged uploads that were never claimed within the TTL.

    Called opportunistically when a new upload is staged, so abandoned uploads
    (their bytes already counted against quota) are reclaimed the next time the
    tree is touched instead of lingering. Best-effort and self-contained: it
    commits its own cleanup and never raises into the caller's flow.
    """
    cutoff = (datetime.now(UTC) - timedelta(seconds=STALE_UPLOAD_TTL_SECONDS)).isoformat()
    stale = db.scalars(
        select(DocumentUpload).where(
            DocumentUpload.workspace_id == tree.id,
            DocumentUpload.created_at < cutoff,
        )
    ).all()
    if not stale:
        return
    urls = [row.url for row in stale]
    try:
        with UnitOfWork(db) as uow:
            for row in stale:
                db.delete(row)
            uow.after_commit(lambda: [delete_media(url) for url in urls])
    except Exception:
        return


def delete_document_file(
    db: Session, uow: UnitOfWork, *, tree: Workspace, user: User, file: DocumentFile
) -> None:
    """Remove one file from its document inside *uow*, undoably.

    Shared by the file-delete route and the composite save. Records the delete
    with a snapshot of the file, its text and the citations pointing at it, and
    moves the bytes to trash only after the row is durably gone: trashing first
    would leave a live row pointing at a missing file if the commit then failed.
    """
    url = file.url if file.kind == "file" else None
    record_activity(
        db,
        workspace_id=tree.id,
        actor=user,
        action="delete",
        target_type="document_file",
        target_id=file.id,
        target_label=file.filename,
        details=document_file_delete_snapshot(
            file,
            url,
            db.get(DocumentFileText, file.id),
            list(
                db.scalars(
                    select(MemberFieldCitation.id).where(
                        MemberFieldCitation.document_file_id == file.id
                    )
                )
            ),
        ),
    )
    db.delete(file)
    if url is not None:
        uow.after_commit(lambda: trash_media(url))


def _persist_save_plan(
    db: Session,
    *,
    tree: Workspace,
    user: User,
    document_id: str,
    existing: Document | None,
    plan: DocumentSavePlan,
    payload: DocumentSave,
    now: str,
) -> Document:
    """Apply *plan* as one ``UnitOfWork`` — upsert the document, replace member
    links, attach/remove/rename files, and record the activity — then, only
    once that commits, trash the now-unreferenced old bytes and publish.

    The old bytes are moved *after* the rows that replaced them are durable,
    so a crash mid-way leaves at worst some unreferenced bytes rather than a
    live row pointing at a missing file. A commit failure rolls the whole edit
    back — the staged uploads (still referenced by their ``DocumentUpload``
    rows) and the previous files both survive.
    """
    with UnitOfWork(db) as uow:
        if plan.is_create:
            document = Document(
                id=document_id,
                workspace_id=tree.id,
                title=payload.title,
                description=payload.description,
                document_date=payload.document_date,
                created_at=now,
                updated_at=now,
            )
            db.add(document)
            db.flush()  # document row must exist before its links/files reference it
        else:
            document = existing
            document.title = payload.title
            document.description = payload.description
            document.document_date = payload.document_date
            document.updated_at = now

        replace_member_links(
            db,
            link_model=DocumentMemberLink,
            parent_fk=DocumentMemberLink.document_id,
            parent_id=document_id,
            tree=tree,
            member_ids=payload.member_ids,
        )

        for row in plan.removed_rows:
            delete_document_file(db, uow, tree=tree, user=user, file=row)

        for rename in plan.renames:
            rename.row.filename = rename.filename

        for link in plan.new_links:
            db.add(
                DocumentFile(
                    id=link.id,
                    workspace_id=tree.id,
                    document_id=document_id,
                    kind="link",
                    filename=link.filename,
                    url=link.url,
                    mime_type=None,
                    size=None,
                    created_at=now,
                )
            )

        # Attach staged uploads: promote each to a committed file row (reusing
        # the upload's id so a replay is a no-op) and consume its staging row
        # so the bytes are now owned by the document, not the staging area.
        for upload in plan.attachments:
            db.add(
                DocumentFile(
                    id=upload.id,
                    workspace_id=tree.id,
                    document_id=document_id,
                    kind="file",
                    filename=upload.filename,
                    url=upload.url,
                    mime_type=upload.mime_type,
                    size=upload.size,
                    created_at=now,
                )
            )
            db.delete(upload)

        record_activity(
            db,
            workspace_id=tree.id,
            actor=user,
            action="create" if plan.is_create else "update",
            target_type="document",
            target_id=document_id,
            target_label=payload.title,
        )

        uow.after_commit(
            lambda: publish_workspace_event(
                db, tree, "activity.entry_added", {"workspace_id": tree.id}
            )
        )
        uow.after_commit(
            lambda: publish_workspace_event(
                db,
                tree,
                "workspace.content_changed",
                {"workspace_id": tree.id, "domain": "document"},
            )
        )
    return document


def save_document(
    db: Session,
    *,
    tree: Workspace,
    user: User,
    context: WorkspaceAccessContext,
    document_id: str,
    payload: DocumentSave,
) -> Document:
    """Create or update a document and apply every file change in one unit.

    ``document_id`` is client-supplied and used as the upsert key, so a create
    that is retried updates in place instead of duplicating. Raises
    ``InvalidInputError``, ``NotFoundError``, or ``QuotaExceeded`` on
    validation, ownership, or quota errors — always *before* any rows are
    mutated.
    """
    existing = db.get(Document, document_id)
    if existing is not None and existing.workspace_id != tree.id:
        raise NotFoundError("Document not found")
    is_create = existing is None
    if is_create:
        context.require_write_scope(origin_section(db), domain=DOMAIN)
    else:
        context.require_write_content(
            db, ContentType.DOCUMENT, document_id, domain=DOMAIN
        )

    plan = build_save_plan(
        db, tree=tree, document_id=document_id, is_create=is_create, payload=payload
    )

    document = _persist_save_plan(
        db,
        tree=tree,
        user=user,
        document_id=document_id,
        existing=existing,
        plan=plan,
        payload=payload,
        now=utcnow_iso(),
    )
    db.refresh(document)
    return document
