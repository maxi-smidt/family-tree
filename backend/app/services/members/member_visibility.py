"""Person fields that belong to an area of their own (#1101).

A person is Tree data, but their notes belong to Stories and their portrait
to Photos. Every response, export and copy that carries those fields blanks
them for whoever may not see the area; every write leaves a hidden value
alone, so a client that was shown a blank can't save the blank over it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Member
from app.schemas.family import MemberUpdate
from app.services.workspaces.visibility import WorkspaceAccessContext

MEMBER_FIELD_AREAS: dict[str, str] = {
    "additional_data": "stories",
    "image_data": "gallery",
}


@dataclass(frozen=True)
class MemberFieldMask:
    """Which people each area field may be shown for, for one principal.

    Only fields hidden from somebody are listed, with the ids of the people
    they may still be shown for (a section grant can show an area that the
    whole-tree grant hides).
    """

    visible_for: Mapping[str, frozenset[str]]

    def blanks(self, member_id: str) -> dict[str, None]:
        """The hidden fields of one person, ready to merge over their values."""
        return {
            field: None
            for field, member_ids in self.visible_for.items()
            if member_id not in member_ids
        }

    def one[M: BaseModel](self, member: M) -> M:
        blanks = {
            field: None
            for field in self.blanks(member.id)
            if field in type(member).model_fields
        }
        return member.model_copy(update=blanks) if blanks else member

    def all[M: BaseModel](self, members: Iterable[M]) -> list[M]:
        return [self.one(member) for member in members]


def member_field_mask(
    db: Session, context: WorkspaceAccessContext, member_id: str | None = None
) -> MemberFieldMask:
    """Resolve the mask for one person, or for the whole workspace.

    Costs no query unless one of the caller's grants hides an area.
    """
    visible_for: dict[str, frozenset[str]] = {}
    for field, area in MEMBER_FIELD_AREAS.items():
        if not any(area in grant.restrictions for grant in context.grants):
            continue
        condition = context.member_filter(domain=area)
        if condition is None:
            continue
        statement = select(Member.id).where(
            Member.workspace_id == context.workspace_id, condition
        )
        if member_id is not None:
            statement = statement.where(Member.id == member_id)
        visible_for[field] = frozenset(db.scalars(statement))
    return MemberFieldMask(visible_for)


def _same(a: str | None, b: str | None) -> bool:
    return (a or "").strip() == (b or "").strip()


def authorize_area_fields(
    db: Session, context: WorkspaceAccessContext, member: Member, payload: MemberUpdate
) -> MemberUpdate:
    """Check a save's notes and portrait against Stories and Photos.

    A hidden field is dropped from the payload: the client only ever saw a
    blank and resends it with every save. A field that may be viewed but not
    edited must come back unchanged.
    """
    hidden = member_field_mask(db, context, member.id).blanks(member.id)
    for field, area in MEMBER_FIELD_AREAS.items():
        if field not in payload.model_fields_set or field in hidden:
            continue
        if not _same(getattr(payload, field), getattr(member, field)):
            context.require_write_member(db, member.id, mode="edit", domain=area)
    if not hidden.keys() & payload.model_fields_set:
        return payload
    return MemberUpdate.model_validate(
        payload.model_dump(exclude_unset=True, exclude=set(hidden))
    )


def locked_area_fields(
    db: Session, context: WorkspaceAccessContext, *members: Member
) -> frozenset[str]:
    """The notes/portrait fields this principal may not change on ``members``."""
    return frozenset(
        field
        for field, area in MEMBER_FIELD_AREAS.items()
        if not all(context.can_write_member(db, m.id, domain=area) for m in members)
    )
