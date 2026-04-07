"""routes/components.py - Component query endpoints."""

from fastapi import APIRouter, Query
from services.migration_service import get_components

router = APIRouter()


@router.get("/")
def list_components(
    architecture: str = Query(None, description="Filter by architecture: on-prem or cloud"),
    in_paths: bool = Query(None, description="Filter by presence in critical paths")
):
    """List components with optional filters."""
    comps = get_components()
    if architecture:
        comps = [c for c in comps if c['architecture'] == architecture]
    if in_paths is not None:
        comps = [c for c in comps if c['in_critical_paths'] == in_paths]
    return comps
