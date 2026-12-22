"""Shared event operations: the delete route and the vital-event mirror both
remove events, and both must leave the same undo snapshot behind."""

from sqlalchemy.orm import Session

from app.models import Event, Workspace
from app.models.user import User
from app.services.activity.activity import event_delete_snapshot, record_activity


def delete_event_with_undo(
    db: Session, *, tree: Workspace, user: User, event: Event
) -> None:
    """Delete *event* and record the pre-image the activity log's undo restores.

    Never commits; the caller owns the transaction.
    """
    record_activity(
        db,
        workspace_id=tree.id,
        actor=user,
        action="delete",
        target_type="event",
        target_id=event.id,
        target_label=event.event_type,
        details=event_delete_snapshot(db, event),
    )
    db.delete(event)
