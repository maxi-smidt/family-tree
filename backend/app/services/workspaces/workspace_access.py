"""Read the effective access list (owner + members) for a tree."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User, Workspace, WorkspaceMembership, WorkspaceSectionGrant
from app.schemas.workspace import WorkspaceMemberOut


def list_tree_access(db: Session, tree: Workspace) -> list[WorkspaceMemberOut]:
    owner = db.get(User, tree.owner_id)
    result = [WorkspaceMemberOut(user_id=owner.id, username=owner.username, role="owner")]
    # List workspace grants first, followed by one row per section grant.
    for model in (WorkspaceMembership, WorkspaceSectionGrant):
        rows = db.execute(
            select(model, User.username)
            .join(User, User.id == model.user_id)
            .where(model.workspace_id == tree.id)
        )
        for grant, username in rows:
            result.append(
                WorkspaceMemberOut(
                    user_id=grant.user_id,
                    username=username,
                    role=grant.role,
                    restrictions=list(grant.restrictions or []),
                    read_only=list(grant.read_only or []),
                    section_id=grant.section_id
                    if isinstance(grant, WorkspaceSectionGrant)
                    else None,
                )
            )
    return result
