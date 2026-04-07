"""routes/auth.py - Login endpoint."""

from fastapi import APIRouter
from pydantic import BaseModel
from services.auth_service import authenticate

router = APIRouter()


class LoginRequest(BaseModel):
    username: str
    password: str


@router.post("/login")
def login(req: LoginRequest):
    token = authenticate(req.username, req.password)
    if not token:
        return {"ok": False, "message": "Invalid credentials"}
    return {"ok": True, "token": token}
