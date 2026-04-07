#!/usr/bin/env python3
"""
app.py - Entry point for the Migration Planner REST API.

Run with:
    cd backend
    uvicorn app:app --reload --port 8000
"""

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from routes.migration import router as migration_router
from routes.paths import router as paths_router
from routes.components import router as components_router
from routes.history import router as history_router
from routes.auth import router as auth_router
from services.auth_service import verify_token

app = FastAPI(
    title="Migration Planner API",
    description="REST API for cloud migration planning and optimization",
    version="1.0.0"
)

# CORS to allow requests from the React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routes that do NOT require authentication
PUBLIC_PATHS = {"/api/auth/login", "/api/health", "/docs", "/openapi.json"}


@app.middleware("http")
async def jwt_middleware(request: Request, call_next):
    path = request.url.path
    if path in PUBLIC_PATHS or request.method == "OPTIONS":
        return await call_next(request)

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"detail": "Token required"})

    token = auth_header[7:]
    payload = verify_token(token)
    if not payload:
        return JSONResponse(status_code=401, content={"detail": "Invalid or expired token"})

    request.state.user = payload.get("sub")
    return await call_next(request)


app.include_router(auth_router, prefix="/api/auth", tags=["auth"])
app.include_router(migration_router, prefix="/api/migration", tags=["migration"])
app.include_router(paths_router, prefix="/api/paths", tags=["paths"])
app.include_router(components_router, prefix="/api/components", tags=["components"])
app.include_router(history_router, prefix="/api/history", tags=["history"])


@app.get("/api/health")
def health():
    return {"status": "ok"}
