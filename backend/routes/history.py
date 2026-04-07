"""routes/history.py - CSV upload history endpoints."""

from fastapi import APIRouter
from services.migration_service import (
    list_history, get_history_snapshot, restore_history_snapshot,
    delete_history_snapshot
)

router = APIRouter()


@router.get("/")
def get_history():
    """List all saved snapshots."""
    return list_history()


@router.post("/restore/{snapshot_id}")
def restore(snapshot_id: str):
    """Restore a snapshot and relaunch processing."""
    from services.migration_service import get_history_snapshot, get_progress
    data = get_history_snapshot(snapshot_id)
    if not data:
        return {"ok": False, "message": "Snapshot not found"}
    prog = get_progress()
    if prog.get('status') == 'processing':
        return {"ok": False, "message": "Processing already in progress, please wait"}
    ok = restore_history_snapshot(snapshot_id)
    if not ok:
        return {"ok": False, "message": "Error starting restoration"}
    return {"ok": True, "message": "Restoration started"}


@router.delete("/{snapshot_id}")
def delete(snapshot_id: str):
    """Delete a snapshot from history."""
    delete_history_snapshot(snapshot_id)
    return {"ok": True}
