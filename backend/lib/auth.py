"""Auth core: bcrypt hashing, JWT httpOnly-cookie sessions, FastAPI role guards, audit helper."""

import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, Response
from passlib.context import CryptContext

from lib.db import db

pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Demo deployments may override via backend/.env — rotate before production.
SECRET_KEY = os.environ.get("SECRET_KEY", "bolotoken-demo-secret-rotate-before-production")
COOKIE_NAME = "bt_session"
SESSION_TTL = timedelta(days=7)


def hash_password(plain: str) -> str:
    return pwd_ctx.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return pwd_ctx.verify(plain, hashed)
    except Exception:
        return False


def issue_token(user_id: str) -> str:
    payload = {"sub": user_id, "exp": datetime.now(timezone.utc) + SESSION_TTL}
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE_NAME, token, httponly=True, samesite="lax",
        max_age=int(SESSION_TTL.total_seconds()), path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path="/")


async def current_user(request: Request) -> dict | None:
    """Resolve the signed-in staff user from the session cookie (server-side source of truth)."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    return await db.users.find_one({"id": payload.get("sub", ""), "active": True})


async def require_staff(user: dict | None = Depends(current_user)) -> dict:
    if not user:
        raise HTTPException(status_code=401, detail="sign in required")
    return user


async def require_admin(user: dict = Depends(require_staff)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="administrator access required")
    return user


async def audit(action: str, actor: str = "", role: str = "", target: str = "", details: str = "") -> None:
    """Append an audit-trail entry (logins, queue ops, admin changes)."""
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "ts": datetime.now(timezone.utc),
        "actor": actor or "system",
        "role": role,
        "action": action,
        "target": target,
        "details": details,
    })
