"""Family booking: same phone + different patient names + same doctor each get their own token;
same phone + same name + same doctor is idempotent (returns the same token, duplicate=True)."""

import uuid

import pytest

from .conftest import api_url

# Shares the global clinic_settings doc (booking_open) with test_tscheck_master_controls.py and
# test_tscheck_settings.py — pin all three to the same xdist worker so they run sequentially
# instead of racing the booking_open flag under -n 2.
pytestmark = pytest.mark.xdist_group(name="global_settings")


def _phone() -> str:
    return f"98765{uuid.uuid4().int % 10**5:05d}"


@pytest.fixture(scope="module")
def fresh_doctor(admin_aclient):
    """A disposable tscheck doctor with its own 0/20 daily token quota — the seeded demo doctors
    get capped (max_tokens_per_doctor) by accumulated test traffic over a dev day."""
    admin = admin_aclient
    username = f"tscheck.family.{uuid.uuid4().hex[:8]}"
    r = admin.post("/admin/doctors", json={
        "name": "TEST_Family Doctor", "username": username, "password": "tscheckpass123",
        "specialization": "General Physician", "languages": ["en"], "avg_consult_mins": 8})
    assert r.status_code == 201, r.text
    doc = r.json()
    yield doc
    admin.delete(f"/admin/doctors/{doc['id']}/permanent", params={"confirm": "true"})


@pytest.fixture(autouse=True)
def _booking_lock_guard(booking_lock):
    """This module books appointments; grab booking_lock for each test so it can't land
    inside test_tscheck_master_controls.py's brief close/open-booking window on another
    worker — see conftest.booking_lock."""
    with booking_lock:
        yield


async def test_family_members_share_phone_get_separate_tokens(aclient, fresh_doctor):
    doctor = fresh_doctor
    phone = _phone()

    r1 = await aclient.post(api_url("/appointments"), json={
        "doctor_id": doctor["id"], "patient_name": "TEST_Family Parent", "phone": phone,
        "language": "en", "source": "text"})
    assert r1.status_code == 201, r1.text
    a1 = r1.json()
    assert a1["duplicate"] is False

    r2 = await aclient.post(api_url("/appointments"), json={
        "doctor_id": doctor["id"], "patient_name": "TEST_Family Child", "phone": phone,
        "language": "en", "source": "text"})
    assert r2.status_code == 201, r2.text
    a2 = r2.json()
    assert a2["duplicate"] is False
    assert a2["id"] != a1["id"]
    assert a2["token_label"] != a1["token_label"]
    assert a2["phone_masked"] == a1["phone_masked"], "both tokens should reflect the same shared phone"


async def test_same_name_same_phone_same_doctor_is_idempotent(aclient, fresh_doctor):
    doctor = fresh_doctor
    phone = _phone()
    name = "TEST_Family Repeat"
    r1 = await aclient.post(api_url("/appointments"), json={
        "doctor_id": doctor["id"], "patient_name": name, "phone": phone, "language": "en", "source": "text"})
    assert r1.status_code == 201, r1.text
    a1 = r1.json()

    r2 = await aclient.post(api_url("/appointments"), json={
        "doctor_id": doctor["id"], "patient_name": name, "phone": phone, "language": "en", "source": "text"})
    assert r2.status_code == 201, r2.text
    a2 = r2.json()
    assert a2["id"] == a1["id"]
    assert a2["duplicate"] is True
