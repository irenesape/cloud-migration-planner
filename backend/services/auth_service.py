"""
auth_service.py - JWT authentication with credentials from environment variables.

In production, APP_USERNAME, APP_PASSWORD, and JWT_SECRET are configured
via AWS Secrets Manager -> container environment variables.
"""

import os
import time
import jwt

JWT_SECRET = os.environ.get('JWT_SECRET', 'dev-secret-change-in-prod')
JWT_ALGORITHM = 'HS256'
JWT_EXPIRATION_HOURS = 24

# Single-user credentials (from env / AWS Secrets Manager)
APP_USERNAME = os.environ.get('APP_USERNAME', 'admin')
APP_PASSWORD = os.environ.get('APP_PASSWORD', 'admin')


def authenticate(username: str, password: str) -> str | None:
    """Validate credentials and return a JWT if correct, None otherwise."""
    if username == APP_USERNAME and password == APP_PASSWORD:
        payload = {
            'sub': username,
            'iat': int(time.time()),
            'exp': int(time.time()) + JWT_EXPIRATION_HOURS * 3600,
        }
        return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    return None


def verify_token(token: str) -> dict | None:
    """Verify a JWT and return its payload if valid, None otherwise."""
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
        return None
