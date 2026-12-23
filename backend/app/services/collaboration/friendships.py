"""Friendship lookups, state transitions and share-side effects.

There is at most one ``Friendship`` row per unordered user pair. Helpers here
always consider both orderings so callers never have to care who originally sent
the request.
"""

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import AccessDeniedError
from app.db.base import utcnow_iso
from app.models import (
    Friendship,
    User,
    Workspace,
    WorkspaceMembership,
    WorkspaceSectionGrant,
)
from app.schemas.friendship import FriendOut
from app.services.activity.activity import record_activity
from app.services.unit_of_work import UnitOfWork


def friendship_pair(a_id, b_id):
    """Match a pair of user IDs or SQL columns in either direction."""
    return or_(
        (Friendship.requester_id == a_id) & (Friendship.addressee_id == b_id),
        (Friendship.requester_id == b_id) & (Friendship.addressee_id == a_id),
    )


def get_friendship(db: Session, a_id: str, b_id: str) -> Friendship | None:
    return db.scalar(select(Friendship).where(friendship_pair(a_id, b_id)))


def are_friends(db: Session, a_id: str, b_id: str) -> bool:
    """True iff an accepted friendship exists between the two users."""
    friendship = get_friendship(db, a_id, b_id)
    return friendship is not None and friendship.status == "accepted"


def accepted_friend_ids(db: Session, user_id: str) -> set[str]:
    """Ids of every user that ``user_id`` is accepted friends with."""
    rows = db.scalars(
        select(Friendship).where(
            (Friendship.status == "accepted")
            & or_(
                Friendship.requester_id == user_id,
                Friendship.addressee_id == user_id,
            )
        )
    ).all()
    return {
        row.addressee_id if row.requester_id == user_id else row.requester_id
        for row in rows
    }


def revoke_shared_memberships(
    db: Session, actor: User, other_id: str
) -> list[tuple[Workspace, str]]:
    """Drop all tree access shared between the two users, both directions.

    Keeps the invariant *shared ⇒ friends* true after an unfriend: every
    membership and section grant on a tree ``actor`` owns granted to
    ``other_id`` (or vice-versa) is removed. Logs a "share removed" activity
    entry on each affected tree, same as the explicit unshare route
    (``workspaces.revoke_access``) — ``actor`` is the initiator of the
    unfriend/block even on the tree they don't own, since they're still the
    one causing the loss of access there.

    Returns the affected ``(tree, revoked_user_id)`` pairs, each once however
    many grants the user held on that tree, so callers can
    notify the revoked users once the deletion is committed.
    """
    revoked: dict[tuple[str, str], tuple[Workspace, str]] = {}
    for model in (WorkspaceMembership, WorkspaceSectionGrant):
        rows = db.execute(
            select(model, Workspace)
            .join(Workspace, Workspace.id == model.workspace_id)
            .where(
                or_(
                    (Workspace.owner_id == actor.id) & (model.user_id == other_id),
                    (Workspace.owner_id == other_id) & (model.user_id == actor.id),
                )
            )
        ).all()
        for grant, tree in rows:
            revoked.setdefault((tree.id, grant.user_id), (tree, grant.user_id))
            db.delete(grant)
    for tree, user_id in revoked.values():
        revoked_user = db.get(User, user_id)
        record_activity(
            db,
            workspace_id=tree.id,
            actor=actor,
            action="delete",
            target_type="share",
            target_id=user_id,
            target_label=revoked_user.username if revoked_user else None,
        )
    return list(revoked.values())


def to_friend_out(
    friendship: Friendship, viewer_id: str, other: User | None
) -> FriendOut:
    """Render a friendship row from ``viewer_id``'s perspective."""
    other_id = (
        friendship.addressee_id
        if friendship.requester_id == viewer_id
        else friendship.requester_id
    )
    # "incoming" when the still-pending request was sent *to* the viewer.
    direction = "incoming" if friendship.addressee_id == viewer_id else "outgoing"
    profile_image_url = None
    if friendship.status == "accepted" and other and other.profile_image:
        profile_image_url = (
            f"{settings.API_PREFIX}/friends/{other.id}/profile-image/"
            f"{other.profile_image}"
        )
    return FriendOut(
        user_id=other_id,
        username=other.username if other else "",
        full_name=other.full_name if other else None,
        first_name=other.first_name if other else None,
        last_name=other.last_name if other else None,
        profile_image_url=profile_image_url,
        status=friendship.status,
        direction=direction,
        created_at=friendship.created_at,
        responded_at=friendship.responded_at,
    )


def send_request(db: Session, requester: User, addressee: User) -> Friendship:
    """Create or advance a friend request from ``requester`` to ``addressee``.

    Idempotent and order-aware:
    - a reverse pending request is accepted (mutual interest),
    - a previously declined row is re-opened as pending,
    - an existing accepted/pending row is returned unchanged,
    - a blocked request is denied.
    """
    existing = get_friendship(db, requester.id, addressee.id)
    if existing is not None:
        if existing.status == "blocked":
            raise AccessDeniedError("Friend request not allowed")
        with UnitOfWork(db):
            if existing.status == "declined":
                # Re-open: the current sender becomes the requester again.
                existing.requester_id = requester.id
                existing.addressee_id = addressee.id
                existing.status = "pending"
                existing.created_at = utcnow_iso()
                existing.responded_at = None
            elif existing.status == "pending" and existing.addressee_id == requester.id:
                # The other side already asked us — accept it.
                existing.status = "accepted"
                existing.responded_at = utcnow_iso()
        db.refresh(existing)
        return existing

    friendship = Friendship(
        requester_id=requester.id,
        addressee_id=addressee.id,
        status="pending",
    )
    with UnitOfWork(db):
        db.add(friendship)
    db.refresh(friendship)
    return friendship
