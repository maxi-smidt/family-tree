"""Admin-only user management."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.security import hash_password
from app.db.session import get_db
from app.models import User
from app.schemas.user import UserCreate, UserOut, UserPasswordReset, UserUpdate
from app.services.event_bus import event_bus
from app.services.system.accounts import (
    email_taken,
    end_sessions,
    is_last_active_admin,
)
from app.services.system.admin_audit import record_admin_audit
from app.services.system.user_deletion import schedule_deletion
from app.services.unit_of_work import UnitOfWork

router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(require_admin)])


@router.get("", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.username)).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    current: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if db.scalar(select(User).where(User.username == payload.username)):
        raise HTTPException(status_code=409, detail="Username already taken")
    if email_taken(db, payload.email):
        raise HTTPException(status_code=409, detail="Email already in use")
    user = User(
        username=payload.username,
        email=payload.email,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
        is_admin=payload.is_admin,
        auth_provider="local",
    )
    db.add(user)
    db.flush()
    with UnitOfWork(db):
        record_admin_audit(
            db,
            actor=current,
            action="create",
            subject_type="user",
            subject_id=user.id,
            subject_label=user.username,
            details={"is_admin": user.is_admin},
        )
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: str,
    payload: UserUpdate,
    current: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    if email_taken(db, payload.email, except_user=user):
        raise HTTPException(status_code=409, detail="Email already in use")
    if is_last_active_admin(db, user):
        if payload.is_admin is False:
            raise HTTPException(status_code=400, detail="Cannot demote the last admin")
        if payload.is_active is False:
            raise HTTPException(
                status_code=400, detail="Cannot deactivate the last admin"
            )

    tracked_fields = (
        "email",
        "full_name",
        "is_active",
        "is_admin",
        "tree_quota_bytes",
        "media_quota_bytes",
    )
    before = {field: getattr(user, field) for field in tracked_fields}
    if payload.email is not None:
        user.email = payload.email
    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.password:
        _reset_local_password(user, payload.password)
    deactivated = payload.is_active is False
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.is_admin is not None:
        user.is_admin = payload.is_admin
    # Quota fields: 0 is stored as-is (means "unlimited"); None leaves unchanged.
    # To clear a per-user quota (revert to instance default) pass null in the JSON.
    # We use a sentinel approach: the field validator allows ge=0, and we only
    # update when the key is present in the payload.
    if "tree_quota_bytes" in payload.model_fields_set:
        user.tree_quota_bytes = payload.tree_quota_bytes
    if "media_quota_bytes" in payload.model_fields_set:
        user.media_quota_bytes = payload.media_quota_bytes

    after = {field: getattr(user, field) for field in before}
    changed = {
        key: {"before": before[key], "after": after[key]}
        for key in before
        if before[key] != after[key]
    }
    if payload.password:
        changed["password"] = {"updated": True}
    with UnitOfWork(db) as uow:
        if changed:
            record_admin_audit(
                db,
                actor=current,
                action="update",
                subject_type="user",
                subject_id=user.id,
                subject_label=user.username,
                details={"changes": changed},
            )
        if deactivated:
            uow.after_commit(
                lambda: event_bus.publish(
                    [user.id], "session.invalidate", {"reason": "deactivated"}
                )
            )
        # After the notice above, because this closes the stream it goes out on.
        if payload.password or deactivated:
            end_sessions(uow, user)
    db.refresh(user)
    return user


@router.post("/{user_id}/reset-password", response_model=UserOut)
def reset_password(
    user_id: str,
    payload: UserPasswordReset,
    current: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    _reset_local_password(user, payload.password)
    with UnitOfWork(db) as uow:
        end_sessions(uow, user)
        record_admin_audit(
            db,
            actor=current,
            action="update",
            subject_type="password",
            subject_id=user.id,
            subject_label=user.username,
            details={"admin_reset": True},
        )
    db.refresh(user)
    return user


@router.delete("/{user_id}", response_model=UserOut)
def delete_user(
    user_id: str,
    db: Session = Depends(get_db),
    current: User = Depends(require_admin),
):
    """Schedule an account for deletion after the configured grace period.

    The account is not purged here: it enters a *pending deletion* state (blocked
    from logging in) until the deadline passes, at which point a background sweep
    removes it. An admin can reverse this via ``cancel_deletion`` beforehand.
    """
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if user.id == current.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    if is_last_active_admin(db, user):
        raise HTTPException(status_code=400, detail="Cannot delete the last admin")

    schedule_deletion(db, user, requested_by=current.id)
    with UnitOfWork(db) as uow:
        record_admin_audit(
            db,
            actor=current,
            action="delete",
            subject_type="user",
            subject_id=user.id,
            subject_label=user.username,
            details={"scheduled": True},
        )
        uow.after_commit(
            lambda: event_bus.publish(
                [user.id], "session.invalidate", {"reason": "pending_deletion"}
            )
        )
    return user


@router.delete("/{user_id}/2fa", response_model=UserOut)
def reset_totp(
    user_id: str,
    current: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Admin: remove TOTP 2FA from a user account (lockout recovery)."""
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    with UnitOfWork(db):
        user.totp_enabled = False
        user.totp_secret = None
        user.totp_recovery_codes = None
        record_admin_audit(
            db,
            actor=current,
            action="update",
            subject_type="user",
            subject_id=user.id,
            subject_label=user.username,
            details={"two_factor_reset": True},
        )
    db.refresh(user)
    return user


@router.post("/{user_id}/cancel-deletion", response_model=UserOut)
def cancel_deletion(
    user_id: str,
    current: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Reverse a scheduled deletion, restoring the account's access."""
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    with UnitOfWork(db):
        user.deletion_requested_at = None
        user.deletion_scheduled_for = None
        user.deletion_requested_by = None
        record_admin_audit(
            db,
            actor=current,
            action="update",
            subject_type="user",
            subject_id=user.id,
            subject_label=user.username,
            details={"deletion_cancelled": True},
        )
    db.refresh(user)
    return user


def _reset_local_password(user: User, password: str) -> None:
    if user.auth_provider != "local":
        raise HTTPException(
            status_code=400,
            detail="Password reset is only available for local accounts",
        )
    user.hashed_password = hash_password(password)
