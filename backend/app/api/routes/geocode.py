"""Geocode location strings via the backend-owned Nominatim cache."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import (
    get_readable_workspace,
    get_workspace_access_write,
    get_writable_workspace,
    require_domain,
)
from app.db.session import get_db
from app.models import Workspace
from app.schemas.content import (
    GeocodeCandidate,
    GeocodeOut,
    GeocodeOverrideRequest,
    GeocodeRequest,
)
from app.services.media.geocoding import (
    resolve_batch,
    resolve_single,
    search_candidates,
    set_override,
)
from app.services.workspaces.visibility import WorkspaceAccessContext

router = APIRouter(
    prefix="/workspaces/{workspace_id}/geocode",
    tags=["geocode"],
    dependencies=[Depends(require_domain("events"))],
)


@router.post("", response_model=list[GeocodeOut])
def geocode_batch(
    payload: GeocodeRequest,
    _tree: Workspace = Depends(get_readable_workspace),
    db: Session = Depends(get_db),
):
    """Resolve a batch of location strings to coordinates."""
    return resolve_batch(db, payload.locations)


@router.get("/preview", response_model=GeocodeOut)
def geocode_preview(
    q: str = Query(..., min_length=1),
    _tree: Workspace = Depends(get_readable_workspace),
    db: Session = Depends(get_db),
):
    """Preview geocoding for a single location (used by EventDialog validation)."""
    return resolve_single(db, q)


@router.post("/override", response_model=GeocodeOut)
def geocode_override(
    payload: GeocodeOverrideRequest,
    _tree: Workspace = Depends(get_writable_workspace),
    context: WorkspaceAccessContext = Depends(get_workspace_access_write),
    db: Session = Depends(get_db),
):
    """Store a manual correction for an unresolved (or misresolved) location.

    Mutates the global geocode cache, so this requires Edit on Events (and
    the map) in the tree the request came from — not just read access.
    """
    context.require_write_area("events")
    return set_override(db, payload.query, payload.lat, payload.lon, payload.display_name)


@router.get("/search", response_model=list[GeocodeCandidate])
def geocode_search(
    q: str = Query(..., min_length=1),
    limit: int = Query(5, ge=1, le=10),
    _tree: Workspace = Depends(get_readable_workspace),
    db: Session = Depends(get_db),
):
    """Live Nominatim search for candidates matching an edited query string."""
    return search_candidates(db, q, limit)
