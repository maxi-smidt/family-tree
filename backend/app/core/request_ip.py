"""Client IP resolution behind the bundled nginx reverse proxy.

``Request.client.host`` is the proxy's own bridge address for every request
in the supported Docker deployment (nginx -> backend), so anything that keys
per-caller state by IP (rate limiters, audit logs) needs the original address
nginx forwards instead. See ``frontend/nginx.conf`` for the headers it sets.
"""

from fastapi import Request

from app.core.config import settings


def client_ip(request: Request) -> str | None:
    """The address our outermost trusted proxy saw the request come from.

    Every proxy appends the peer it saw to ``X-Forwarded-For``, so only the
    last ``TRUSTED_PROXY_HOPS`` entries were written by our own proxies.
    Anything further left is whatever the caller sent and is ignored.
    """
    hops = settings.TRUSTED_PROXY_HOPS
    forwarded_for = request.headers.get("x-forwarded-for")
    if hops > 0 and forwarded_for:
        entries = [entry.strip() for entry in forwarded_for.split(",")]
        address = entries[-min(hops, len(entries))]
        if address:
            return address
    return request.client.host if request.client else None
