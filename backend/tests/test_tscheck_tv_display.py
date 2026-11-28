"""Clinic TV display: GET /api/display is public, lists active doctors with now_serving/up_next,
and never exposes patient names or phone numbers."""

import uuid

import pytest

from .conftest import api_url

# NOTE: xdist_group only pins same-named-group tests together under --dist loadgroup; this repo's
# pytest.ini fixes --dist loadscope, which groups by module only and ignores xdist_group. So this
# marker is a no-op here but kept (harmless) in case addopts changes. Previously this module also
# had an autouse "ensure booking open" fixture, which is what *caused* the race with
# test_tscheck_master_controls.py's close_booking test (its own worker could reopen booking mid-test
# from a different process) — removed rather than relying on cross-module worker-affinity.
pytestmark = pytest.mark.xdist_group(name="global_settings")


def _phone() -> str:
    return f"98765{uuid.uuid4().int % 10**5:05d}"


@pytest.fixture
def fresh_doctor(admin_aclient):
    """A disposable tscheck doctor with its own 0/20 daily token quota — the seeded demo doctors
    get capped (max_tokens_per_doctor) by accumulated test traffic over a dev day."""
    admin = admin_aclient
    username = f"tscheck.tv.{uuid.uuid4().hex[:8]}"
    r = admin.post("/admin/doctors", json={
        "name": "TEST_TvDisplay Doctor", "username": username, "password": "tscheckpass123",
        "specialization": "General Physician", "languages": ["en"], "avg_consult_mins": 8})
    assert r.status_code == 201, r.text
    doc = r.json()
    yield doc
    admin.delete(f"/admin/doctors/{doc['id']}/permanent", params={"confirm": "true"})


async def test_display_lists_doctors_without_patient_identifiers(aclient, fresh_doctor, booking_lock):
    doctor = fresh_doctor
    patient_name = "TEST_TvDisplay Secret"
    phone = _phone()
    with booking_lock:
        booked = await aclient.post(api_url("/appointments"), json={
            "doctor_id": doctor["id"], "patient_name": patient_name, "phone": phone,
            "language": "en", "source": "text"})
    assert booked.status_code == 201, booked.text
    token_label = booked.json()["token_label"]

    r = await aclient.get(api_url("/display"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert "doctors" in body and isinstance(body["doctors"], list)
    assert len(body["doctors"]) >= 1

    raw = r.text
    assert patient_name not in raw, "TV display must never show patient names"
    assert phone not in raw, "TV display must never show phone numbers"

    mine = next((d for d in body["doctors"] if d["doctor_id"] == doctor["id"]), None)
    assert mine is not None
    assert "now_serving" in mine and "up_next" in mine
    # our freshly booked (still waiting) token should appear somewhere as up_next or now_serving
    all_tokens = list(mine["up_next"])
    if mine.get("now_serving"):
        all_tokens.append(mine["now_serving"]["token_label"])
    assert token_label in all_tokens or mine["waiting"] >= 1
