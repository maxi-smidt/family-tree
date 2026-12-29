"""Shared read-side helpers for member routes.

Covers public member projections and tree-scoped member
lookup used across the member, subtree and link routers.
"""

from collections.abc import Sequence

from sqlalchemy import Row
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.models import Member, Workspace
from app.schemas.family import PublicMemberOut
from app.services.members.living import hidden_member_ids
from app.services.workspaces.visibility import WorkspaceAccessContext

PUBLIC_MEMBER_COLUMNS = (
    Member.id,
    Member.gender,
    Member.academic_title,
    Member.first_name,
    Member.middle_names,
    Member.baptismal_name,
    Member.last_name,
    Member.maiden_name,
    Member.image_data,
    Member.date_of_birth,
    Member.date_of_death,
    Member.deceased,
    Member.is_collapsed,
    Member.position_x,
    Member.position_y,
)


def public_member_payloads(
    db: Session, context: WorkspaceAccessContext, rows: Sequence[Row]
) -> list[dict]:
    hidden = hidden_member_ids(db, context, rows)
    return [
        (
            PublicMemberOut(
                id=row.id,
                is_collapsed=row.is_collapsed,
                position_x=row.position_x,
                position_y=row.position_y,
                hidden=True,
            )
            if row.id in hidden
            else PublicMemberOut(**row._mapping)
        ).model_dump(by_alias=True)
        for row in rows
    ]


def get_member(db: Session, tree: Workspace, member_id: str) -> Member:
    member = db.get(Member, member_id)
    if member is None or member.workspace_id != tree.id:
        raise NotFoundError("Member not found")
    return member
