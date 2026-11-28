"""Demo credentials removed: old shared id '123456' no longer logs in (empty or any password).
Admin login with the real admin/BoloAdmin@2026 credential and the 422-on-empty-password
behavior are already covered by test_bolotoken.py (test_admin_login_empty_password_rejected,
test_admin_login_with_password) — not duplicated here to avoid tripping the shared
8-attempts/5min login rate limiter. Admin password change (then restore) is exercised via the
already-authenticated session-scoped admin_aclient fixture, so it costs zero extra /auth/login
calls against the rate limiter."""

import httpx
import pytest

from .conftest import api_url


@pytest.mark.asyncio
async def test_old_demo_username_123456_no_longer_works():
    async with httpx.AsyncClient(timeout=30.0) as c:
        r = await c.post(api_url("/auth/login"), json={"username": "123456", "password": ""})
        assert r.status_code in (401, 422), r.text
        r2 = await c.post(api_url("/auth/login"), json={"username": "123456", "password": "123456"})
        assert r2.status_code == 401, r2.text


def test_admin_can_change_password_then_restore(admin_aclient):
    """Change the admin password via the authenticated session, confirm the API accepted it
    (200 + no error), then immediately restore the original — uses the shared session cookie
    so it needs no extra POST /auth/login call."""
    admin = admin_aclient
    temp_password = "TscheckTemp@2026!"
    r1 = admin.post("/auth/change-password", json={"old_password": "Clinic@Admin2026", "new_password": temp_password})
    assert r1.status_code == 200, r1.text
    assert r1.json().get("ok") is True
    # restore immediately — old_password for this call is now temp_password
    r2 = admin.post("/auth/change-password", json={"old_password": temp_password, "new_password": "Clinic@Admin2026"})
    assert r2.status_code == 200, r2.text
    # sanity: the still-valid session can still reach an admin-only endpoint afterward
    r3 = admin.get("/admin/settings")
    assert r3.status_code == 200, r3.text
