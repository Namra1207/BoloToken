"""Settings additions: admin can save booking_open, max_tokens_per_doctor, dashboard_refresh_secs,
tv_ticker, tv_announce_english, tv_repeat via PUT /api/admin/settings and tv_ticker shows on the
public /api/display. Original settings are restored at the end."""

import uuid

import pytest

from .conftest import api_url

# See test_tscheck_family_booking.py — same xdist_group to avoid racing the shared
# clinic_settings doc under -n 2.
pytestmark = pytest.mark.xdist_group(name="global_settings")


async def test_settings_additions_persist_and_ticker_reaches_display(admin_aclient):
    """NOTE: mutates global clinic settings briefly, restored in finally. Run serially
    (pytest -n 0) to avoid racing other modules that rely on default settings under xdist -n 2."""
    admin = admin_aclient
    original = (admin.get("/admin/settings")).json()
    try:
        marker = f"TEST_ticker {uuid.uuid4().hex[:8]}"
        payload = {
            "booking_open": True,
            "max_tokens_per_doctor": 37,
            "dashboard_refresh_secs": 11,
            "tv_ticker": marker,
            "tv_announce_english": False,
            "tv_repeat": 2,
        }
        put_resp = admin.put("/admin/settings", json=payload)
        assert put_resp.status_code == 200, put_resp.text
        saved = put_resp.json()
        for k, v in payload.items():
            assert saved[k] == v, f"{k} did not persist: expected {v}, got {saved[k]}"

        display = admin.get("/display")
        assert display.status_code == 200
        assert display.json()["ticker"] == marker
        assert display.json()["repeat"] == 2
        assert display.json()["announce_english"] is False
    finally:
        restore = {k: original[k] for k in (
            "name", "tagline", "address", "phone", "opening_hours", "avg_consult_mins",
            "supported_languages", "booking_open", "max_tokens_per_doctor",
            "dashboard_refresh_secs", "tv_ticker", "tv_announce_english", "tv_repeat")}
        r = admin.put("/admin/settings", json=restore)
        assert r.status_code == 200, r.text
