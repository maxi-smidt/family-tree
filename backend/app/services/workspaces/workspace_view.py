"""Workspace -> WorkspaceOut serialization, shared by private/public routes."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User, Workspace, WorkspaceMembership
from app.schemas.workspace import WorkspaceOut
from app.services.workspace_roles import role_for
from app.services.workspaces.grants import best_grant
from app.services.workspaces.visibility import resolve_access_context
from app.services.workspaces.workspace_state import workspace_last_opened


class _Unset:
    """Sentinel type so ``None`` remains a valid explicit ``last_opened`` value."""


_UNSET = _Unset()


def tree_out(
    db: Session,
    tree: Workspace,
    user: User | None,
    shared_count: int | None = None,
    last_opened: str | None | _Unset = _UNSET,
) -> WorkspaceOut:
    out = WorkspaceOut.model_validate(tree)
    if user is None:
        out.role = "viewer"
    else:
        context = resolve_access_context(db, tree, user)
        if tree.owner_id == user.id or user.is_admin:
            # An admin may have an explicit viewer or editor role on this tree.
            out.role = role_for(db, tree, user)
        else:
            # Role and restrictions must come from the same grant.
            grant = best_grant(context.grants)
            out.role = grant.role if grant else None
            out.restrictions = list(grant.restrictions) if grant else []
            out.read_only = list(grant.read_only) if grant else []
        if out.role in ("owner", "editor"):
            out.can_create_sections = context.can_write_scope(None, domain="tree")
    if shared_count is None:
        shared_count = db.scalar(
            select(func.count())
            .select_from(WorkspaceMembership)
            .where(WorkspaceMembership.workspace_id == tree.id)
        )
    out.shared_count = shared_count or 0
    out.public_password_protected = tree.public_password_hash is not None
    if isinstance(last_opened, _Unset):
        last_opened = (
            workspace_last_opened(db, tree.id, user.id) if user is not None else None
        )
    out.last_opened = last_opened
    return out
