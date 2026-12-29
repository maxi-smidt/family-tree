"""Sessions, two-factor setup, admin and address rules around accounts."""

import asyncio

import pyotp
import pytest

from app.api.routes.sse import stream_events
from app.core.config import settings
from app.core.request_ip import client_ip
from app.core.security import (
    create_access_token,
    create_sse_ticket_token,
    create_totp_session_token,
)
from app.db.base import utcnow_iso
from app.models import User
from app.services.event_bus import event_bus
from app.services.system.accounts import SESSIONS_ENDED
from tests.conftest import API, auth, make_user

OLD_PW = "pw123456"
NEW_PW = "newpw789"


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _me(client, headers) -> int:
    return client.get(f"{API}/auth/me", headers=headers).status_code


# --- Sessions ----------------------------------------------------------------


def test_password_change_ends_other_sessions_but_keeps_this_one(client, db):
    alice = make_user(db, "alice", password=OLD_PW)
    old = auth(alice)
    assert _me(client, old) == 200

    res = client.post(
        f"{API}/auth/password",
        headers=old,
        json={"current_password": OLD_PW, "new_password": NEW_PW},
    )

    assert res.status_code == 200
    assert _me(client, old) == 401
    assert client.post(f"{API}/auth/refresh", headers=old).status_code == 401
    new = _bearer(res.json()["access_token"])
    assert _me(client, new) == 200
    refreshed = client.post(f"{API}/auth/refresh", headers=new)
    assert _me(client, _bearer(refreshed.json()["access_token"])) == 200


def test_failed_password_change_keeps_sessions(client, db):
    alice = make_user(db, "alice", password=OLD_PW)
    res = client.post(
        f"{API}/auth/password",
        headers=auth(alice),
        json={"current_password": "wrong", "new_password": NEW_PW},
    )
    assert res.status_code == 400
    assert _me(client, auth(alice)) == 200


@pytest.mark.parametrize("route", ["reset", "patch"])
def test_admin_password_reset_ends_the_users_sessions(client, db, route):
    admin = make_user(db, "admin", is_admin=True)
    alice = make_user(db, "alice", password=OLD_PW)
    old = auth(alice)

    if route == "reset":
        res = client.post(
            f"{API}/users/{alice.id}/reset-password",
            headers=auth(admin),
            json={"password": NEW_PW},
        )
    else:
        res = client.patch(
            f"{API}/users/{alice.id}", headers=auth(admin), json={"password": NEW_PW}
        )

    assert res.status_code == 200
    assert _me(client, old) == 401
    assert _me(client, auth(admin)) == 200
    login = client.post(
        f"{API}/auth/login", json={"username": "alice", "password": NEW_PW}
    )
    assert _me(client, _bearer(login.json()["access_token"])) == 200


def test_reactivated_account_has_to_sign_in_again(client, db):
    admin = make_user(db, "admin", is_admin=True)
    alice = make_user(db, "alice")
    old = auth(alice)
    for active in (False, True):
        client.patch(
            f"{API}/users/{alice.id}", headers=auth(admin), json={"is_active": active}
        )
    assert _me(client, old) == 401


def test_other_account_changes_keep_the_user_signed_in(client, db):
    admin = make_user(db, "admin", is_admin=True)
    alice = make_user(db, "alice")
    client.patch(
        f"{API}/users/{alice.id}", headers=auth(admin), json={"full_name": "Alice A."}
    )
    assert _me(client, auth(alice)) == 200


def test_token_from_before_the_upgrade_still_works(client, db, monkeypatch):
    alice = make_user(db, "alice")
    monkeypatch.setattr("app.core.security._TOKEN_VERSION_CLAIM", "unused")
    token = create_access_token(alice.id)
    monkeypatch.undo()
    assert _me(client, _bearer(token)) == 200


def test_half_finished_logins_and_stream_tickets_end_too(client, db):
    alice = make_user(db, "alice")
    alice.totp_secret = pyotp.random_base32()
    alice.totp_enabled = True
    session_token = create_totp_session_token(alice.id)
    ticket = create_sse_ticket_token(alice.id)
    alice.token_version = 1
    db.commit()

    res = client.post(
        f"{API}/auth/totp",
        json={
            "session_token": session_token,
            "code": pyotp.TOTP(alice.totp_secret).now(),
        },
    )
    assert res.status_code == 401
    assert client.get(f"{API}/sse/events?ticket={ticket}").status_code == 401


def test_open_stream_closes_when_sessions_end(db):
    class ConnectedRequest:
        async def is_disconnected(self) -> bool:
            return False

    alice_id = make_user(db, "alice").id

    async def read_stream() -> list[str]:
        response = await stream_events(
            ConnectedRequest(), ticket=create_sse_ticket_token(alice_id), db=db
        )
        (queue,) = event_bus._subscribers[alice_id]
        queue.put_nowait({"type": "backup.completed", "data": {}})
        queue.put_nowait({"type": SESSIONS_ENDED, "data": {}})
        return [chunk async for chunk in response.body_iterator]

    chunks = asyncio.run(asyncio.wait_for(read_stream(), timeout=10))

    assert [chunk.split("\n")[0] for chunk in chunks] == [
        "event: connected",
        "event: backup.completed",
    ]
    assert alice_id not in event_bus._subscribers


# --- Two-factor setup --------------------------------------------------------


def test_two_factor_secret_cannot_be_read_or_replaced_while_on(client, db):
    alice = make_user(db, "alice", password=OLD_PW)
    headers = auth(alice)
    secret = client.post(f"{API}/auth/2fa/setup", headers=headers).json()["secret"]
    assert client.get(f"{API}/auth/2fa/qr-code", headers=headers).status_code == 200
    code = pyotp.TOTP(secret).now()
    assert (
        client.post(
            f"{API}/auth/2fa/enable", headers=headers, json={"code": code}
        ).status_code
        == 200
    )
    db.refresh(alice)
    recovery_codes = alice.totp_recovery_codes

    assert client.get(f"{API}/auth/2fa/qr-code", headers=headers).status_code == 404
    assert client.post(f"{API}/auth/2fa/setup", headers=headers).status_code == 400
    db.refresh(alice)
    assert alice.totp_secret == secret
    assert alice.totp_recovery_codes == recovery_codes

    disabled = client.post(
        f"{API}/auth/2fa/disable",
        headers=headers,
        json={"password": OLD_PW, "code": code},
    )
    assert disabled.status_code == 204
    assert client.post(f"{API}/auth/2fa/setup", headers=headers).status_code == 200


# --- Last admin --------------------------------------------------------------


@pytest.mark.parametrize("other", ["none", "inactive", "pending"])
def test_last_active_admin_cannot_be_removed(client, db, other):
    admin = make_user(db, "admin", is_admin=True, password=OLD_PW)
    if other != "none":
        second = make_user(db, "second", is_admin=True, is_active=other != "inactive")
        if other == "pending":
            second.deletion_requested_at = utcnow_iso()
            db.commit()

    for changes in ({"is_admin": False}, {"is_active": False}):
        res = client.patch(f"{API}/users/{admin.id}", headers=auth(admin), json=changes)
        assert res.status_code == 400
    res = client.post(
        f"{API}/auth/delete-account", headers=auth(admin), json={"password": OLD_PW}
    )
    assert res.json()["detail"] == "cannot_delete_last_admin"
    db.refresh(admin)
    assert admin.is_admin and admin.is_active and admin.deletion_requested_at is None


def test_one_of_two_admins_can_be_deactivated_and_demoted(client, db):
    admin = make_user(db, "admin", is_admin=True)
    second = make_user(db, "second", is_admin=True)
    for changes in ({"is_active": False}, {"is_admin": False}):
        res = client.patch(f"{API}/users/{second.id}", headers=auth(admin), json=changes)
        assert res.status_code == 200


# --- Validation messages -----------------------------------------------------


def test_password_longer_than_bcrypt_allows_is_a_422(client, db):
    admin = make_user(db, "admin", is_admin=True)
    for password, status in (("ä" * 37, 422), ("ä" * 36, 201)):
        res = client.post(
            f"{API}/users",
            headers=auth(admin),
            json={"username": "bob", "password": password},
        )
        assert res.status_code == status


def test_duplicate_email_is_a_409(client, db, monkeypatch):
    admin = make_user(db, "admin", is_admin=True)
    alice = make_user(db, "alice")
    new_user = {"username": "bob", "password": NEW_PW, "email": alice.email}

    created = client.post(f"{API}/users", headers=auth(admin), json=new_user)
    updated = client.patch(
        f"{API}/users/{admin.id}", headers=auth(admin), json={"email": alice.email}
    )
    monkeypatch.setattr(settings, "ALLOW_SELF_REGISTRATION", True)
    registered = client.post(f"{API}/auth/register", json=new_user)

    for res in (created, updated, registered):
        assert res.status_code == 409
        assert res.json()["detail"] == "Email already in use"
    assert db.query(User).count() == 2
    # Saving a user without changing the address is fine.
    kept = client.patch(
        f"{API}/users/{alice.id}", headers=auth(admin), json={"email": alice.email}
    )
    assert kept.status_code == 200


# --- Client address ----------------------------------------------------------


class _Request:
    def __init__(self, forwarded_for: str | None) -> None:
        self.headers = {"x-forwarded-for": forwarded_for} if forwarded_for else {}
        self.client = type("Peer", (), {"host": "172.18.0.3"})()


@pytest.mark.parametrize(
    ("hops", "forwarded_for", "expected"),
    [
        (1, None, "172.18.0.3"),
        (1, "203.0.113.7", "203.0.113.7"),
        (1, "198.51.100.1, 203.0.113.7", "203.0.113.7"),
        (2, "198.51.100.1, 203.0.113.7, 10.0.0.2", "203.0.113.7"),
        (2, "203.0.113.7", "203.0.113.7"),
        (0, "203.0.113.7", "172.18.0.3"),
    ],
)
def test_client_ip_only_trusts_our_own_proxies(
    monkeypatch, hops, forwarded_for, expected
):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_HOPS", hops)
    assert client_ip(_Request(forwarded_for)) == expected


def test_login_attempts_are_limited_per_visitor(client, db):
    make_user(db, "alice", password=OLD_PW)

    def login(address: str, password: str) -> int:
        return client.post(
            f"{API}/auth/login",
            headers={"X-Forwarded-For": address},
            json={"username": "alice", "password": password},
        ).status_code

    for attempt in range(settings.LOGIN_MAX_ATTEMPTS):
        assert login(f"10.9.9.{attempt}, 203.0.113.7", "wrong") == 401
    assert login("10.9.9.99, 203.0.113.7", OLD_PW) == 429
    assert login("203.0.113.8", OLD_PW) == 200
