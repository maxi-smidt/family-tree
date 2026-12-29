"""Server-Sent Events endpoint.

Clients subscribe to real-time tree-change notifications here. Because
EventSource cannot send Authorization headers, an authenticated client first
exchanges its access token for a one-purpose, short-lived SSE ticket.
"""

import asyncio
import json
import logging
from collections.abc import AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import ACCOUNT_PENDING_DELETION, get_current_user
from app.core.security import create_sse_ticket_token, decode_sse_ticket_token
from app.db.session import get_db
from app.models import User
from app.services.event_bus import event_bus
from app.services.system.accounts import SESSIONS_ENDED

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/sse", tags=["sse"])

_POLL_INTERVAL = 1.0  # seconds between disconnect checks
_HEARTBEAT_INTERVAL = 25.0  # seconds between SSE heartbeats


def _resolve_user_from_ticket(ticket: str, db: Session) -> str:
    """Validate *ticket* using the provided *db* session and return the user_id.

    Raises ``HTTPException(401)`` on any failure.
    """
    try:
        user_id, token_version = decode_sse_ticket_token(ticket)
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid token") from exc

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="Inactive or unknown user")
    if token_version != user.token_version:
        raise HTTPException(status_code=401, detail="Session ended")
    if user.deletion_requested_at is not None:
        raise HTTPException(status_code=401, detail=ACCOUNT_PENDING_DELETION)
    return user_id


async def _messages(request: Request, queue: asyncio.Queue) -> AsyncGenerator[str, None]:
    """The queued events and a regular heartbeat, until the client is gone.

    The heartbeat keeps proxies / load-balancers from closing an idle
    connection. It is a named event rather than a comment, so the client can
    tell a quiet connection from a dead one. The client listens for nothing
    else, so it is sent on time however many events pass in between.
    """
    clock = asyncio.get_running_loop().time
    last_ping = clock()
    while not await request.is_disconnected():
        try:
            event = await asyncio.wait_for(queue.get(), timeout=_POLL_INTERVAL)
            if event["type"] == SESSIONS_ENDED:
                # The client reconnects with a fresh ticket, which only a
                # session that is still valid can get.
                return
            yield f"event: {event['type']}\ndata: {json.dumps(event['data'])}\n\n"
        except TimeoutError:
            pass
        if clock() - last_ping >= _HEARTBEAT_INTERVAL:
            last_ping = clock()
            yield "event: ping\ndata: {}\n\n"


@router.post("/ticket")
def create_sse_ticket(user: User = Depends(get_current_user)) -> dict[str, str]:
    return {"ticket": create_sse_ticket_token(user.id, token_version=user.token_version)}


@router.get("/events")
async def stream_events(
    request: Request,
    ticket: str | None = Query(None, max_length=4096),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Subscribe to tree-change events via Server-Sent Events."""
    if not ticket:
        raise HTTPException(status_code=401, detail="Ticket required")

    user_id = _resolve_user_from_ticket(ticket, db)
    # Close the DB session before streaming — we must NOT hold it open for the
    # lifetime of the SSE stream (which may last hours).
    db.close()

    queue = await event_bus.subscribe(user_id)

    async def event_stream() -> AsyncGenerator[str, None]:
        try:
            # Signal a successful connection immediately.
            yield "event: connected\ndata: {}\n\n"

            async for message in _messages(request, queue):
                yield message
        finally:
            event_bus.unsubscribe(user_id, queue)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
