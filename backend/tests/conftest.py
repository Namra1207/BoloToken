"""Pre-scaffolded pytest fixtures for the FastAPI backend.

Tests hit the live uvicorn process managed by supervisor (not an in-process ASGI app), so
the app under test is the same one the frontend and Playwright see. Do NOT re-create this
file — add app-specific fixtures below the marker at the bottom.
"""

import os

import httpx
import pytest
import pytest_asyncio

BACKEND_URL = os.environ.get("BACKEND_URL", "http://localhost:8001")
API_URL = f"{BACKEND_URL}/api"


def api_url(path: str = "") -> str:
    """Absolute URL for an /api route: api_url("/status") -> http://localhost:8001/api/status."""
    return f"{API_URL}{path}"


@pytest.fixture(scope="session")
def backend_url() -> str:
    return BACKEND_URL


@pytest.fixture
def client():
    """Sync httpx client rooted at /api — the default for endpoint tests.

    Example:
        def test_status(client):
            assert client.get("/status").status_code == 200
    """
    with httpx.Client(base_url=API_URL, timeout=30.0) as c:
        yield c


@pytest_asyncio.fixture
async def aclient():
    """Async variant, for tests that also await motor/backend helpers directly."""
    async with httpx.AsyncClient(base_url=API_URL, timeout=30.0) as c:
        yield c


# --- app-specific fixtures below this line ---

import httpx as _httpx


import filelock

# Cross-process mutual-exclusion lock for the global clinic_settings.booking_open flag.
# --dist loadscope (fixed in pytest.ini) groups workers by module only, NOT by xdist_group
# marker (that needs --dist loadgroup) — so tests in different files that toggle or depend on
# booking_open can land on different xdist workers and genuinely race in real time. Any test
# that closes/reopens booking_open, or that books an appointment and needs booking_open to be
# in a known state for the duration of that call, acquires this lock for that single critical
# section so the two kinds of operations can never interleave across worker processes.
_BOOKING_LOCK_PATH = "/tmp/.tscheck_booking_open.lock"


@pytest.fixture(scope="session")
def booking_lock():
    return filelock.FileLock(_BOOKING_LOCK_PATH, timeout=30)


ADMIN_PASSWORD = "Clinic@Admin2026"


@pytest.fixture(scope="session")
def admin_aclient():
    """Session-scoped (per xdist worker) admin session, sync client (avoids event-loop-scope
    issues with session-scoped async fixtures under asyncio_mode=auto) — also avoids hammering
    the login rate-limiter (max 8 attempts/5min/ip+username) across many tscheck test files.
    Call its methods with `await` is NOT needed — it is a plain sync httpx.Client; tests just
    call c.get(...)/c.post(...) directly (no await) even inside an `async def` test.

    Admin's default password (BoloAdmin@2026) was forced-changed to Clinic@Admin2026 per the
    "forced password change on first sign-in" security fix — this fixture logs in with the
    current real password. If a fresh env still has the default password + must_change_password
    flag, it transparently performs the forced change so the fixture still works."""
    c = _httpx.Client(base_url=API_URL, timeout=30.0)
    r = c.post("/auth/login", json={"username": "admin", "password": ADMIN_PASSWORD})
    if r.status_code != 200:
        # fresh/un-migrated env: still on default password, do the forced change once.
        r2 = c.post("/auth/login", json={"username": "admin", "password": "BoloAdmin@2026"})
        assert r2.status_code == 200, r2.text
        r3 = c.post("/auth/change-password", json={"old_password": "BoloAdmin@2026", "new_password": ADMIN_PASSWORD})
        assert r3.status_code == 200, r3.text
    else:
        assert r.json().get("must_change_password") is False
    yield c
    c.close()
