"""Forced password change on first sign-in (security fix for default credentials).

Admin creates a tscheck- doctor with a known temp password; that doctor's first login is
flagged must_change_password=True and every protected API 403s with "password change required"
until they change it. Passwords under 8 chars are rejected. Uses only a fixture doctor this test
creates (never touches a seeded account).
"""

import time

import pytest


def test_new_doctor_forced_password_change(admin_aclient):
    admin = admin_aclient
    uname = f"tscheck.pwdoc.{int(time.time())}"
    temp_password = "TempDoc123"

    r = admin.post(
        "/admin/doctors",
        json={
            "name": "TEST_Forced Password Doctor",
            "username": uname,
            "password": temp_password,
            "specialization": "General",
            "languages": ["en"],
            "avg_consult_mins": 10,
            "start_time": "09:00",
            "end_time": "17:00",
            "weekdays": [0, 1, 2, 3, 4],
        },
    )
    assert r.status_code in (200, 201), r.text
    doctor_id = r.json()["id"]

    try:
        import httpx

        with httpx.Client(base_url=admin.base_url, timeout=30.0) as c:
            login = c.post("/auth/login", json={"username": uname, "password": temp_password})
            assert login.status_code == 200, login.text
            assert login.json()["must_change_password"] is True

            # blocked from any protected API until password changed
            blocked = c.get(f"/queue/{doctor_id}")
            assert blocked.status_code == 403
            assert "password change required" in blocked.text.lower()

            # too-short rejected
            short = c.post(
                "/auth/change-password",
                json={"old_password": temp_password, "new_password": "short1"},
            )
            assert short.status_code in (400, 422)

            new_password = "TscheckDoc@2026!"
            changed = c.post(
                "/auth/change-password",
                json={"old_password": temp_password, "new_password": new_password},
            )
            assert changed.status_code == 200, changed.text

            # now unblocked
            ok = c.get(f"/queue/{doctor_id}")
            assert ok.status_code == 200, ok.text

            # old temp password no longer works
            with httpx.Client(base_url=admin.base_url, timeout=30.0) as c2:
                relog_old = c2.post("/auth/login", json={"username": uname, "password": temp_password})
                assert relog_old.status_code == 401

                relog_new = c2.post("/auth/login", json={"username": uname, "password": new_password})
                assert relog_new.status_code == 200
                assert relog_new.json()["must_change_password"] is False
    finally:
        admin.delete(f"/admin/doctors/{doctor_id}", params={"confirm": "true"})
