"""Rules shared by the self-service and the admin account routes."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User
from app.services.event_bus import event_bus
from app.services.unit_of_work import UnitOfWork

# Tells the SSE endpoint to close a user's open streams. It never reaches the
# browser as an event.
SESSIONS_ENDED = "sessions.ended"


def email_taken(
    db: Session, email: str | None, *, except_user: User | None = None
) -> bool:
    if not email:
        return False
    query = select(User.id).where(User.email == email)
    if except_user is not None:
        query = query.where(User.id != except_user.id)
    return db.scalar(query.limit(1)) is not None


def is_last_active_admin(db: Session, user: User) -> bool:
    """True when nobody else could administer the instance without ``user``.

    Deactivated admins and admins whose account is waiting to be deleted can't
    sign in, so they don't count.
    """
    if not user.is_admin or not user.is_active or user.deletion_requested_at is not None:
        return False
    other_admin = db.scalar(
        select(User.id)
        .where(
            User.id != user.id,
            User.is_admin.is_(True),
            User.is_active.is_(True),
            User.deletion_requested_at.is_(None),
        )
        .limit(1)
    )
    return other_admin is None


def end_sessions(uow: UnitOfWork, user: User) -> None:
    """Invalidate every token issued to ``user`` so far and close their live
    update streams once the surrounding unit of work commits."""
    user_id = user.id
    user.token_version += 1
    uow.after_commit(lambda: event_bus.publish([user_id], SESSIONS_ENDED, {}))
