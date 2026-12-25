"""GEDCOM 5.5.1 tree import.

Runs the GEDCOM import in a background job (``do_import_gedcom``). Simpler
than the native bundle import
(``app.services.interchange.bundles.tree_bundle_import``) — GEDCOM carries
members, relations and events — but shares the same quota-enforcement and
rollback contract.

GEDCOM import always creates a new workspace, like the native bundle
importer; it never merges into an existing one (#1016 scoped that out —
matching sections/members from an arbitrary GEDCOM file into an existing
workspace's own is a separate, product-level feature, not part of this
migration to the workspace contract).
"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy.orm import Session

from app.db.base import utcnow_iso
from app.db.session import SessionLocal
from app.models import (
    ContentScope,
    ContentType,
    Event,
    EventMemberLink,
    Member,
    Relation,
    User,
    Workspace,
)
from app.services.activity.activity import record_activity
from app.services.event_bus import publish_workspace_event
from app.services.interchange.bundles.bundle_types import GedcomParseResult
from app.services.interchange.bundles.tree_bundle_import import (
    BULK_CHUNK,
    bulk_insert_chunked,
    enforce_import_quota,
)
from app.services.media.storage import delete_workspace_media
from app.services.system.job_service import ProgressCallback
from app.services.unit_of_work import UnitOfWork
from app.services.workspaces.workspace_state import mark_workspace_opened


def _insert_events(db: Session, tree: Workspace, parsed: GedcomParseResult) -> None:
    created_at = utcnow_iso()
    events = parsed["events"]
    bulk_insert_chunked(
        db,
        Event,
        [
            {**event, "workspace_id": tree.id, "created_at": created_at}
            for event in events
        ],
    )
    # A bulk insert bypasses the listener that records each event's origin
    # (see app.services.provenance), so write the workspace-wide scopes here.
    bulk_insert_chunked(
        db,
        ContentScope,
        [
            {
                "content_type": str(ContentType.EVENT),
                "content_id": event["id"],
                "workspace_id": tree.id,
                "section_id": None,
                "created_at": created_at,
            }
            for event in events
        ],
    )
    bulk_insert_chunked(db, EventMemberLink, [dict(row) for row in parsed["event_links"]])


def do_import_gedcom(
    progress_cb: ProgressCallback,
    parsed: GedcomParseResult,
    tree_name: str,
    user_id: str,
) -> str:
    """Run the GEDCOM import in a background thread; return new workspace_id."""
    progress_cb(5)
    db = SessionLocal()
    workspace_id: str | None = None
    try:
        tree = Workspace(
            id=str(uuid4()),
            name=tree_name,
            owner_id=user_id,
            created_at=utcnow_iso(),
        )
        db.add(tree)
        db.flush()
        mark_workspace_opened(db, tree.id, user_id)
        workspace_id = tree.id
        progress_cb(15)

        members = parsed.get("members", [])
        total_members = max(len(members), 1)
        inserted_member_ids: set[str] = set()

        # Build mapping dicts for bulk insert; collect ids for relation filter.
        member_dicts: list[dict] = []
        for i, m in enumerate(members):
            data = dict(m)
            data.pop("tree_id", None)
            data["workspace_id"] = tree.id
            member_dicts.append(data)
            inserted_member_ids.add(m["id"])
            if i % BULK_CHUNK == 0:
                progress_cb(15 + int(55 * i / total_members))

        bulk_insert_chunked(db, Member, member_dicts)
        db.flush()
        progress_cb(70)

        relation_dicts: list[dict] = [
            {
                "workspace_id": tree.id,
                "from_member_id": rel["from_member_id"],
                "to_member_id": rel["to_member_id"],
                "relation_type": rel["relation_type"],
            }
            for rel in parsed.get("relations", [])
            if (
                rel["from_member_id"] in inserted_member_ids
                and rel["to_member_id"] in inserted_member_ids
            )
        ]
        bulk_insert_chunked(db, Relation, relation_dicts)
        progress_cb(80)

        _insert_events(db, tree, parsed)
        progress_cb(90)

        enforce_import_quota(db, tree)
        user = db.get(User, user_id)
        with UnitOfWork(db) as uow:
            if user is not None:
                record_activity(
                    db,
                    workspace_id=tree.id,
                    actor=user,
                    action="create",
                    target_type="import",
                    target_id=tree.id,
                    target_label=tree.name,
                )
                uow.after_commit(
                    lambda: publish_workspace_event(
                        db, tree, "activity.entry_added", {"workspace_id": tree.id}
                    )
                )
        return tree.id
    except Exception:
        # allowlisted-rollback: this background job's own session — covers a
        # failure anywhere above, not just the narrow UnitOfWork block's commit.
        db.rollback()
        if workspace_id:
            delete_workspace_media(workspace_id)
        raise
    finally:
        db.close()
