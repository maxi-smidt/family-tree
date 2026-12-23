"""Shared errors and access fingerprints for workspace cursors."""

import hashlib

from app.core.exceptions import ConflictError, InvalidInputError
from app.services.workspaces.visibility import WorkspaceAccessContext


class InvalidCursorError(InvalidInputError):
    """Malformed, expired, tampered, or cross-principal cursor.

    Always reported with the same generic detail: a caller must not be able to
    tell which of those it was, nor learn anything about the workspace the
    cursor was minted for.
    """

    def __init__(self) -> None:
        super().__init__("Invalid or expired cursor")


class StaleCursorError(ConflictError):
    """The source data or focus changed and pagination must restart."""

    def __init__(self) -> None:
        super().__init__("stale_cursor")


def cursor_digest(*parts: object) -> str:
    raw = "\x1f".join(str(part) for part in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def visibility_fingerprint(context: WorkspaceAccessContext) -> str:
    """Identify the caller *and* the extent of what they may currently read.

    Built from the resolved ``WorkspaceAccessContext`` (#984): revoking a
    share, changing a role or its restrictions — workspace-wide or on any one
    section grant — or rotating a public link all change one of
    ``context.fingerprint_parts()``, which retires every cursor issued under
    the old access.
    """
    return cursor_digest("access", *context.fingerprint_parts())
