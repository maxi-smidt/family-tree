"""Integration tests for the SSE endpoint.

The streaming response is an infinite async generator that cannot be
consumed end-to-end in the synchronous TestClient without the connection
being torn down server-side.  These tests cover the authentication-gate
logic (the most critical path); the streaming protocol itself is covered
by the event-bus unit tests and the E2E playwright suite.
"""

import asyncio

from app.api.routes import sse
from app.core.security import create_access_token, create_sse_ticket_token
from tests.conftest import API, auth, make_user


def test_sse_no_token_returns_401(client):
    res = client.get(f"{API}/sse/events")
    assert res.status_code == 401


def test_sse_invalid_token_returns_401(client):
    res = client.get(f"{API}/sse/events?ticket=not-a-real-token")
    assert res.status_code == 401


def test_sse_inactive_user_returns_401(client, db):
    user = make_user(db, "inactive", is_active=False)
    ticket = create_sse_ticket_token(user.id)
    res = client.get(f"{API}/sse/events?ticket={ticket}")
    assert res.status_code == 401


def test_sse_ticket_requires_normal_authentication(client, db):
    user = make_user(db, "ticket-user")

    response = client.post(f"{API}/sse/ticket", headers=auth(user))

    assert response.status_code == 200
    assert response.json()["ticket"]


def test_access_token_is_not_accepted_as_sse_ticket(client, db):
    user = make_user(db, "access-token-user")
    access_token = create_access_token(user.id)

    response = client.get(f"{API}/sse/events?ticket={access_token}")

    assert response.status_code == 401


def test_heartbeat_is_sent_on_a_busy_connection(monkeypatch):
    monkeypatch.setattr(sse, "_HEARTBEAT_INTERVAL", 0.05)

    class ConnectedRequest:
        async def is_disconnected(self) -> bool:
            return False

    async def first_ping() -> int:
        """How many events arrive before the first ping."""
        queue: asyncio.Queue = asyncio.Queue()

        async def keep_busy() -> None:
            while True:
                queue.put_nowait({"type": "presence.updated", "data": {}})
                await asyncio.sleep(0.005)

        busy = asyncio.create_task(keep_busy())
        events = 0
        try:
            async for message in sse._messages(ConnectedRequest(), queue):
                if message.startswith("event: ping"):
                    return events
                events += 1
        finally:
            busy.cancel()
        raise AssertionError("the stream ended without a ping")

    assert asyncio.run(asyncio.wait_for(first_ping(), timeout=2)) > 0
