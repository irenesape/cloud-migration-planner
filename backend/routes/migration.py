"""routes/migration.py - Endpoints for data upload, status queries, and migrations."""

from typing import List, Optional
from fastapi import APIRouter, Body
from pydantic import BaseModel
from services.migration_service import (
    has_data, start_upload_and_process, get_stored_results,
    get_progress, get_baseline, get_algorithms,
    evaluate_with_migrated, get_path_latency, get_graph_data
)

router = APIRouter()


class UploadPayload(BaseModel):
    nodes: list
    edges: list
    paths: list
    settings: dict


@router.get("/status")
def status():
    """Check if processed data is available."""
    return {"ready": has_data()}


@router.get("/progress")
def progress():
    """Return current processing progress."""
    return get_progress()


@router.post("/upload")
def upload(payload: UploadPayload):
    """Receive clean data and launch background processing."""
    started = start_upload_and_process(
        payload.nodes, payload.edges, payload.paths, payload.settings
    )
    if not started:
        return {"ok": False, "message": "Processing already in progress"}
    return {"ok": True, "message": "Processing started"}


@router.get("/all")
def get_all():
    """Return all stored results."""
    results = get_stored_results()
    if not results:
        return {"ready": False}
    return results


@router.get("/baseline")
def baseline():
    b = get_baseline()
    if not b:
        return {"error": "No processed data available"}
    return b


@router.get("/algorithms")
def algorithms():
    a = get_algorithms()
    if not a:
        return {"error": "No processed data available"}
    return a


@router.post("/evaluate")
def evaluate_migration(migrated: List[str] = Body(...)):
    return evaluate_with_migrated(migrated)


@router.post("/path-latency/{path_id}")
def path_latency(path_id: int, migrated: Optional[List[str]] = Body(None)):
    result = get_path_latency(path_id, migrated)
    if result is None:
        return {"error": f"Path {path_id} not found"}
    return result


@router.post("/graph")
def graph_data(migrated: Optional[List[str]] = Body(None)):
    return get_graph_data(migrated)
