"""Seeded doctor Dr. Kavita Shah was missing in a previous retest (seed-data loss bug, now
fixed) — verify she is back in GET /api/doctors and her login still works, flagged for a
forced password change. Per the briefing: do NOT change her password, only verify the flag.
"""

import httpx
import pytest


def test_kavita_shah_present_in_doctor_list(backend_url):
    with httpx.Client(base_url=f"{backend_url}/api", timeout=30.0) as c:
        docs = c.get("/doctors").json()
        names = [d["name"] for d in docs]
        assert "Dr. Kavita Shah" in names, names
        shah = next(d for d in docs if d["name"] == "Dr. Kavita Shah")
        assert shah["active"] is True


def test_dr_shah_login_forced_password_change_flagged(backend_url):
    with httpx.Client(base_url=f"{backend_url}/api", timeout=30.0) as c:
        r = c.post("/auth/login", json={"username": "dr.shah", "password": "shah123"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["role"] == "doctor"
        assert body["name"] == "Dr. Kavita Shah"
        # Not changing her password (seeded/shared account) — just confirming the forced
        # first-sign-in flag is set, and that a protected call is blocked until changed.
        assert body["must_change_password"] is True
        blocked = c.get(f"/queue/{body['doctor_id']}")
        assert blocked.status_code == 403
        assert "password change required" in blocked.text.lower()
