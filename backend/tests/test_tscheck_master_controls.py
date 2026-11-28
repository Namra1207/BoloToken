"""Admin master controls: destructive actions require ?confirm=true (428 otherwise); close/open
booking gate POST /api/appointments with 423; appointment editor can rename a patient; a freshly
created test doctor can be permanently deleted. Pause/resume and booking_open are restored after."""

import uuid

import pytest

from .conftest import api_url

# See test_tscheck_family_booking.py — same xdist_group to avoid racing the shared
# clinic_settings.booking_open flag under -n 2.
pytestmark = pytest.mark.xdist_group(name="global_settings")


def _phone() -> str:
    return f"98765{uuid.uuid4().int % 10**5:05d}"


@pytest.fixture
def fresh_doctor(admin_aclient):
    admin = admin_aclient
    username = f"tscheck.master.{uuid.uuid4().hex[:8]}"
    r = admin.post("/admin/doctors", json={
        "name": "TEST_Master Doctor", "username": username, "password": "tscheckpass123",
        "specialization": "General Physician", "languages": ["en"], "avg_consult_mins": 8})
    assert r.status_code == 201, r.text
    doc = r.json()
    yield doc
    admin.delete(f"/admin/doctors/{doc['id']}/permanent", params={"confirm": "true"})


async def test_destructive_master_action_requires_confirm(admin_aclient):
    r = admin_aclient.post("/admin/master/cancel_all_today")
    assert r.status_code == 428, r.text
    # never actually confirmed — nothing was cancelled by this test


async def test_close_booking_then_open_booking_restores_access(admin_aclient, fresh_doctor, booking_lock):
    """Mutates the global booking_open setting briefly. Holds booking_lock for the whole
    close -> attempt-booking -> reopen critical section so no other worker process's booking
    attempt (which also takes booking_lock, see conftest.booking_lock) can race it under -n 2."""
    admin = admin_aclient
    with booking_lock:
        try:
            close_resp = admin.post("/admin/master/close_booking")
            assert close_resp.status_code == 200, close_resp.text

            blocked = admin.post("/appointments", json={
                "doctor_id": fresh_doctor["id"], "patient_name": "TEST_ShouldNotBook", "phone": _phone(),
                "language": "en", "source": "text"})
            assert blocked.status_code == 423, blocked.text
        finally:
            reopen = admin.post("/admin/master/open_booking")
            assert reopen.status_code == 200, reopen.text
            settings = admin.get("/admin/settings")
            assert settings.json()["booking_open"] is True


async def test_pause_all_then_resume_all(admin_aclient):
    admin = admin_aclient
    try:
        pause_resp = admin.post("/admin/master/pause_all")
        assert pause_resp.status_code == 200, pause_resp.text
        display = admin.get("/display")
        assert display.status_code == 200
        if display.json()["doctors"]:
            assert any(d["paused"] for d in display.json()["doctors"])
    finally:
        resume_resp = admin.post("/admin/master/resume_all")
        assert resume_resp.status_code == 200, resume_resp.text
        display_after = admin.get("/display")
        assert all(not d["paused"] for d in display_after.json()["doctors"])


async def test_admin_can_rename_patient_in_appointments_editor(admin_aclient, fresh_doctor, booking_lock):
    admin = admin_aclient
    with booking_lock:
        booked = admin.post("/appointments", json={
            "doctor_id": fresh_doctor["id"], "patient_name": "TEST_RenameMe", "phone": _phone(),
            "language": "en", "source": "text"})
    assert booked.status_code == 201, booked.text
    appt_id = booked.json()["id"]

    new_name = "TEST_Renamed Patient"
    edit_resp = admin.put(f"/admin/appointments/{appt_id}", json={"patient_name": new_name})
    assert edit_resp.status_code == 200, edit_resp.text
    assert edit_resp.json()["patient_name"] == new_name

    listing = admin.get("/admin/appointments")
    row = next(r for r in listing.json() if r["id"] == appt_id)
    assert row["patient_name"] == new_name


async def test_new_test_doctor_can_be_permanently_deleted(admin_aclient):
    admin = admin_aclient
    username = f"tscheck.doc.{uuid.uuid4().hex[:8]}"
    create_resp = admin.post("/admin/doctors", json={
        "name": "TEST_Disposable Doctor", "username": username, "password": "tscheckpass123",
        "specialization": "General Physician", "languages": ["en"], "avg_consult_mins": 10})
    assert create_resp.status_code == 201, create_resp.text
    doctor_id = create_resp.json()["id"]

    no_confirm = admin.delete(f"/admin/doctors/{doctor_id}/permanent")
    assert no_confirm.status_code == 428, no_confirm.text

    del_resp = admin.delete(f"/admin/doctors/{doctor_id}/permanent", params={"confirm": "true"})
    assert del_resp.status_code == 200, del_resp.text

    listing = admin.get("/admin/doctors")
    assert all(d["id"] != doctor_id for d in listing.json())
