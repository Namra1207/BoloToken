"""Staff login (admin + doctors) over httpOnly-cookie sessions. Patients never log in."""

import time
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from lib.auth import (audit, clear_session_cookie, current_user, hash_password,
                      issue_token, require_signed_in, set_session_cookie, verify_password)
from lib.db import db
from models.models import ChangePasswordIn, LoginIn, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])

_login_attempts: dict[str, list[float]] = {}


def _rate_ok(key: str) -> bool:
    now = time.time()
    window = [t for t in _login_attempts.get(key, []) if now - t < 300]
    if len(window) >= 8:
        _login_attempts[key] = window
        return False
    window.append(now)
    _login_attempts[key] = window
    return True


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, request: Request, response: Response):
    ip = request.client.host if request.client else "?"
    if not _rate_ok(f"{ip}:{body.username}"):
        raise HTTPException(status_code=429, detail="too many attempts — try again in a few minutes")

    username = body.username.strip()
    user = await db.users.find_one({"username": username, "active": True})
    password = body.password
    if not password:
        raise HTTPException(status_code=422, detail="password is required")

    if not user or not verify_password(password, user["password_hash"]):
        await audit("login_failed", actor=username)
        raise HTTPException(status_code=401, detail="invalid username or password")

    set_session_cookie(response, issue_token(user["id"]))
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": datetime.now(timezone.utc)}})
    await audit("login", actor=user["username"], role=user["role"])

    doctor = await db.doctors.find_one({"user_id": user["id"]})
    return UserOut(id=user["id"], username=user["username"], name=user["name"],
                   role=user["role"], doctor_id=doctor["id"] if doctor else None,
                   must_change_password=bool(user.get("must_change_password")))


@router.get("/me", response_model=UserOut)
async def me(user: dict | None = Depends(current_user)):
    if not user:
        raise HTTPException(status_code=401, detail="not signed in")
    doctor = await db.doctors.find_one({"user_id": user["id"]})
    return UserOut(id=user["id"], username=user["username"], name=user["name"],
                   role=user["role"], doctor_id=doctor["id"] if doctor else None,
                   must_change_password=bool(user.get("must_change_password")))


@router.post("/logout")
async def logout(response: Response, user: dict | None = Depends(current_user)):
    clear_session_cookie(response)
    if user:
        await audit("logout", actor=user["username"], role=user["role"])
    return {"ok": True}


@router.post("/change-password")
async def change_password(body: ChangePasswordIn, user: dict = Depends(require_signed_in)):
    if not verify_password(body.old_password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="current password is incorrect")
    if len(body.new_password) < 8:
        raise HTTPException(status_code=422, detail="new password must be at least 8 characters")
    if body.new_password == body.old_password:
        raise HTTPException(status_code=422, detail="choose a password different from the current one")
    await db.users.update_one({"id": user["id"]}, {"$set": {
        "password_hash": hash_password(body.new_password), "must_change_password": False}})
    await audit("password_changed", actor=user["username"], role=user["role"])
    return {"ok": True}
