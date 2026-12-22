"""Shared offset pagination + filtering for activity-log endpoints."""

from collections.abc import Collection, Mapping, Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.activity import ActivityLog
from app.schemas.activity import ActivityOut, ActivityPageOut
from app.services.activity.activity_areas import redact_details, visible_target_types
from app.services.workspaces.visibility import WorkspaceAccessContext


def hidden_activity_areas(context: WorkspaceAccessContext) -> frozenset[str]:
    """The areas whose content must not reach this caller through the log.

    Activity entries contain user-provided labels and undo snapshots, so
    merely hiding the source route is not enough: a restricted shared member
    could otherwise read the protected content from the audit trail. Owners
    and admins are unrestricted. Without a whole-tree membership, an area
    hidden by any of the caller's section grants counts as hidden: entries
    don't record which section they concern.
    """
    if context.is_owner_or_admin:
        return frozenset()
    governing = [g for g in context.grants if g.section_id is None] or context.grants
    return frozenset(area for grant in governing for area in grant.restrictions)


def activity_page(
    db: Session,
    workspace_ids: Sequence[str],
    *,
    limit: int,
    offset: int,
    actor: str | None = None,
    action: str | None = None,
    target_type: str | None = None,
    hidden_areas: Mapping[str, Collection[str]] | None = None,
) -> ActivityPageOut:
    """Return one offset-based page of newest-first activity for ``workspace_ids``.

    ``total`` reflects the applied filters so callers can paginate the filtered
    set; ``actors`` lists the distinct actor usernames across the (unfiltered)
    workspaces so a filter dropdown stays complete regardless of the current page.
    """
    hidden_areas = hidden_areas or {}
    base_filters = [ActivityLog.workspace_id.in_(workspace_ids)]
    for workspace_id, areas in hidden_areas.items():
        if areas:
            base_filters.append(
                or_(
                    ActivityLog.workspace_id != workspace_id,
                    ActivityLog.target_type.in_(visible_target_types(areas)),
                )
            )

    filters = list(base_filters)
    if actor:
        filters.append(ActivityLog.actor_username == actor)
    if action:
        filters.append(ActivityLog.action == action)
    if target_type:
        filters.append(ActivityLog.target_type == target_type)

    total = db.scalar(select(func.count()).select_from(ActivityLog).where(*filters)) or 0

    rows = db.scalars(
        select(ActivityLog)
        .where(*filters)
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    actors = db.scalars(
        select(ActivityLog.actor_username)
        .where(
            *base_filters,
            ActivityLog.actor_username.is_not(None),
        )
        .distinct()
        .order_by(ActivityLog.actor_username)
    ).all()

    return ActivityPageOut(
        entries=[
            ActivityOut.model_validate(row).model_copy(
                update={
                    "details": redact_details(
                        row.details, hidden_areas.get(row.workspace_id, ())
                    )
                }
            )
            for row in rows
        ],
        total=total,
        actors=list(actors),
    )
