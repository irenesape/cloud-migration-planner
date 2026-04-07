"""routes/paths.py - Critical path query endpoints."""

from fastapi import APIRouter, Query
from services.migration_service import get_all_paths, get_violators

router = APIRouter()


@router.get("/")
def list_paths(threshold: float = Query(150.0, description="Latency threshold in ms")):
    """List all paths with latency and compliance status."""
    return get_all_paths(threshold)


@router.get("/violators")
def list_violators(threshold: float = Query(150.0)):
    """List only paths that violate the threshold."""
    return get_violators(threshold)
