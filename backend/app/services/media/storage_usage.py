"""Per-owner storage usage calculation and quota enforcement.

Usage is computed on read (no cached counters) so it stays consistent after
all delete/cascade paths. Quotas are stored on the User as nullable BigInteger
columns (NULL → fall back to instance default; 0 or None after fallback = unlimited).
"""

from __future__ import annotations

from typing import Literal, TypedDict

import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import QuotaExceeded
from app.core.media_config import (
    DEFAULT_MEDIA_QUOTA_MB,
    DEFAULT_TREE_QUOTA_MB,
    MEBIBYTE,
)
from app.db.base import Base
from app.models.content import (
    Document,
    DocumentFile,
    DocumentFileText,
    DocumentMemberLink,
    Event,
    EventDocumentLink,
    EventMemberLink,
    GalleryImage,
    GalleryMemberLink,
    GalleryUnknownFace,
    MemberFieldCitation,
    MemberTask,
    MemberTaskLink,
    Story,
    StoryDocumentLink,
    StoryMemberLink,
)
from app.models.family import Member, MemberDisease, Relation
from app.models.workspace import Workspace
from app.services.media.storage import MEDIA_TRASH_DIR_NAME
from app.services.system.settings_service import get_int_setting


class UsageBreakdown(TypedDict):
    tree_bytes: int
    media_bytes: int
    total_bytes: int


class OwnerQuotas(TypedDict):
    """Effective quota limits for a tree's owner (None = unlimited)."""

    tree_quota_bytes: int | None
    media_quota_bytes: int | None


class MediaQuotaWarning(TypedDict):
    workspace_id: str
    used_bytes: int
    quota_bytes: int


# ---------------------------------------------------------------------------
# Usage calculation
# ---------------------------------------------------------------------------


def _byte_length(db: Session, column: sa.ColumnElement) -> sa.ColumnElement[int]:
    """SQL for the UTF-8 length of *column*'s value written out as text."""
    if isinstance(column.type, sa.Boolean):
        length = sa.case((column.is_(True), len("True")), else_=len("False"))
        return sa.case((column.is_(None), 0), else_=length)
    if db.get_bind().dialect.name == "sqlite":
        # length() counts characters for text, but bytes for a blob.
        text_length = sa.func.length(
            sa.cast(sa.cast(column, sa.Text), sa.LargeBinary), type_=sa.Integer
        )
    else:
        text_length = sa.func.octet_length(sa.cast(column, sa.Text), type_=sa.Integer)
    return sa.func.coalesce(text_length, 0)


def _tree_model_bytes_for_tree_ids(db: Session, workspace_ids: list[str]) -> int:
    """Estimate the bytes of all structured rows, one query per model.

    Sums the length of every column value written out as text. This is a
    deliberately rough estimate used only for relative quota accounting and
    does not reflect on-disk storage exactly. The database adds it up, because
    every save of a person checks it: loading the rows of a large tree here
    took a second or more. It stays consistent after deletes because it is
    recomputed from the live rows on every read.
    """
    if not workspace_ids:
        return 0

    def sum_rows(
        model: type[Base], workspace_id: sa.ColumnElement, parent: type[Base] | None
    ) -> int:
        row_bytes = sum(
            (_byte_length(db, column) for column in sa.inspect(model).columns),
            sa.literal(0),
        )
        statement = sa.select(sa.func.sum(row_bytes)).select_from(model)
        if parent is not None:
            statement = statement.join(parent)
        return int(db.scalar(statement.where(workspace_id.in_(workspace_ids))) or 0)

    total = 0
    for model in (
        Member,
        Relation,
        MemberDisease,
        MemberTask,
        GalleryImage,
        Event,
        Story,
        Document,
        DocumentFile,
        DocumentFileText,
        MemberFieldCitation,
    ):
        total += sum_rows(model, model.workspace_id, None)

    # Link rows belong to the workspace of their parent, via its foreign key.
    for model, parent in (
        (MemberTaskLink, MemberTask),
        (GalleryMemberLink, GalleryImage),
        (GalleryUnknownFace, GalleryImage),
        (EventMemberLink, Event),
        (StoryMemberLink, Story),
        (DocumentMemberLink, Document),
        (EventDocumentLink, Document),
        (StoryDocumentLink, Document),
    ):
        total += sum_rows(model, parent.workspace_id, parent)
    return total


def _tree_model_bytes(db: Session, workspace_id: str) -> int:
    """Sum the estimated byte footprint of all structured rows for *workspace_id*."""
    return _tree_model_bytes_for_tree_ids(db, [workspace_id])


def _media_bytes(workspace_id: str) -> int:
    """Sum on-disk file sizes under ``media_root/<workspace_id>/``.

    Counts files in the tree directory and in the ``originals/`` subdirectory
    used by gallery ``"both"`` mode. Excludes ``.trash/`` — media a delete has
    moved into per-tree trash (see ``app.services.media.storage.trash_media``) no
    longer counts against quota, even though it survives on disk until the
    retention sweep purges it. Returns 0 when the directory does not exist
    (e.g. tree has no media).
    """
    tree_dir = settings.media_root / workspace_id
    if not tree_dir.is_dir():
        return 0
    total = 0
    try:
        for entry in tree_dir.rglob("*"):
            if MEDIA_TRASH_DIR_NAME in entry.relative_to(tree_dir).parts:
                continue
            if not entry.is_symlink() and entry.is_file():
                try:
                    total += entry.stat().st_size
                except OSError:
                    pass
    except OSError:
        pass
    return total


def compute_usage(db: Session, workspace_id: str) -> UsageBreakdown:
    """Return ``{tree_bytes, media_bytes, total_bytes}`` for *workspace_id*."""
    tb = _tree_model_bytes(db, workspace_id)
    mb = _media_bytes(workspace_id)
    return {"tree_bytes": tb, "media_bytes": mb, "total_bytes": tb + mb}


def _owned_workspace_ids(db: Session, owner_id: str) -> list[str]:
    return list(db.scalars(sa.select(Workspace.id).where(Workspace.owner_id == owner_id)))


def _media_bytes_for_tree_ids(workspace_ids: list[str]) -> int:
    return sum(_media_bytes(workspace_id) for workspace_id in workspace_ids)


def compute_owner_usage(db: Session, owner_id: str) -> UsageBreakdown:
    """Return combined usage for every tree owned by *owner_id*.

    Structured rows are summed using one query per model across all owned tree
    IDs. Media files remain filesystem-backed, so their directories are walked
    once each.
    """
    workspace_ids = _owned_workspace_ids(db, owner_id)
    tb = _tree_model_bytes_for_tree_ids(db, workspace_ids)
    mb = _media_bytes_for_tree_ids(workspace_ids)
    return {"tree_bytes": tb, "media_bytes": mb, "total_bytes": tb + mb}


# ---------------------------------------------------------------------------
# Quota resolution
# ---------------------------------------------------------------------------


def _instance_quota_bytes(db: Session, key_mb: str, default_mb: int) -> int | None:
    """Read an instance-level quota in MB and convert to bytes.

    Returns ``None`` when the effective value is 0 (= unlimited).
    """
    mb = get_int_setting(db, key_mb, default_mb)
    if mb <= 0:
        return None
    return mb * MEBIBYTE


def owner_quotas(db: Session, tree) -> OwnerQuotas:
    """Resolve effective quota limits for *tree*'s owner.

    Reads the two quota columns from the owner User row; falls back to the
    instance-default settings when a column is NULL; returns None when the
    effective value is 0 (= unlimited).
    """
    from app.models.user import User  # avoid circular at module level

    owner = db.get(User, tree.owner_id)
    if owner is None:
        return {
            "tree_quota_bytes": None,
            "media_quota_bytes": None,
        }

    def _resolve(user_col: int | None, instance_key: str, default_mb: int) -> int | None:
        if user_col is not None:
            return user_col if user_col > 0 else None
        return _instance_quota_bytes(db, instance_key, default_mb)

    return {
        "tree_quota_bytes": _resolve(
            owner.tree_quota_bytes, "default_tree_quota_mb", DEFAULT_TREE_QUOTA_MB
        ),
        "media_quota_bytes": _resolve(
            owner.media_quota_bytes, "default_media_quota_mb", DEFAULT_MEDIA_QUOTA_MB
        ),
    }


# ---------------------------------------------------------------------------
# Quota enforcement
# ---------------------------------------------------------------------------
# QuotaExceeded itself lives in app.core.exceptions, alongside the other
# DomainError subclasses; imported above and re-raised here.


def _check_bucket(
    bucket: Literal["tree", "media"],
    quota: int,
    current: int,
    incoming: int,
) -> None:
    would_be = current + incoming
    if would_be > quota:
        raise QuotaExceeded(bucket, quota, current, would_be)


def check_media_quota(db: Session, tree, incoming_bytes: int) -> None:
    """Raise QuotaExceeded if media would exceed the owner's total quota."""
    quotas = owner_quotas(db, tree)
    if quotas["media_quota_bytes"] is None:
        return  # unlimited — fast path

    used = _media_bytes_for_tree_ids(_owned_workspace_ids(db, tree.owner_id))
    _check_bucket("media", quotas["media_quota_bytes"], used, incoming_bytes)


def check_workspace_quota(db: Session, tree, incoming_bytes: int) -> None:
    """Raise QuotaExceeded if data would exceed the owner's total quota."""
    quotas = owner_quotas(db, tree)
    if quotas["tree_quota_bytes"] is None:
        return  # unlimited — fast path

    used = _tree_model_bytes_for_tree_ids(db, _owned_workspace_ids(db, tree.owner_id))
    _check_bucket("tree", quotas["tree_quota_bytes"], used, incoming_bytes)


_WARNING_THRESHOLD = 0.9


def media_warning(db: Session, tree) -> MediaQuotaWarning | None:
    """Return a warning when owner media usage reaches 90 % of quota.

    Returns None when the quota is unlimited or usage is below the threshold.
    """
    quotas = owner_quotas(db, tree)
    quota = quotas["media_quota_bytes"]
    if quota is None:
        return None  # unlimited
    used = _media_bytes_for_tree_ids(_owned_workspace_ids(db, tree.owner_id))
    if used >= quota * _WARNING_THRESHOLD:
        return {"workspace_id": tree.id, "used_bytes": used, "quota_bytes": quota}
    return None


def check_full_usage_quota(db: Session, tree) -> None:
    """Raise QuotaExceeded if the owner's current usage exceeds a quota.

    Unlike check_workspace_quota/check_media_quota (which project an additional
    increment before a row is added), this verifies the fully-materialised
    state and is meant for bulk operations such as import, where all rows and
    media files have already been written/flushed. The caller is responsible
    for rolling back (DB + media) when this raises.
    """
    quotas = owner_quotas(db, tree)
    if all(v is None for v in quotas.values()):
        return  # everything unlimited — fast path

    workspace_ids = _owned_workspace_ids(db, tree.owner_id)
    if quotas["tree_quota_bytes"] is not None:
        used = _tree_model_bytes_for_tree_ids(db, workspace_ids)
        _check_bucket("tree", quotas["tree_quota_bytes"], used, 0)
    if quotas["media_quota_bytes"] is not None:
        _check_bucket(
            "media",
            quotas["media_quota_bytes"],
            _media_bytes_for_tree_ids(workspace_ids),
            0,
        )
