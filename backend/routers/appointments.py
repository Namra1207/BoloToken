"""Public patient booking: token generation, live queue status, cancellation, feedback, tracker."""

import os
import re
import uuid
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.dates import today_iso
from models.models import (AppointmentOut, BookingIn, FeedbackIn, LiveStatus, TrackItem)

router = APIRouter(prefix="/appointments", tags=["appointments"])

ACTIVE = ["waiting", "called", "in_consultation"]
LOCAL_TZ = ZoneInfo(os.environ.get("APP_TZ", "Asia/Kolkata"))


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def norm_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise HTTPException(status_code=422, detail="enter a valid 10-digit Indian mobile number")
    return digits


def mask_phone(phone: str) -> str:
    return f"\u2022\u2022\u2022\u2022\u2022{phone[-3:]}"


def initials(name: str) -> str:
    words = [w for w in name.replace("Dr.", "").replace("Dr", "").split() if w.isalpha()]
    if not words:
        return "T"
    if len(words) == 1:
        return words[0][:2].upper()
    return (words[0][0] + words[-1][0]).upper()


async def next_seq(doctor_id: str, date: str) -> int:
    """Atomic per-doctor-per-day sequence — two simultaneous bookings can never share a token.
    Self-heals if rows were inserted outside the counter (seed/import): never goes below max(token_no)."""
    key = f"{doctor_id}:{date}"
    top = await db.appointments.find_one({"doctor_id": doctor_id, "appt_date": date},
                                         sort=[("token_no", -1)], projection={"token_no": 1})
    if top:
        await db.counters.update_one({"_id": key}, {"$max": {"seq": int(top["token_no"])}}, upsert=True)
    doc = await db.counters.find_one_and_update(
        {"_id": key}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER)
    return int(doc["seq"])


async def active_rows(doctor_id: str, date: str) -> list[dict]:
    rows = await db.appointments.find(
        {"doctor_id": doctor_id, "appt_date": date, "status": {"$in": ACTIVE}}
    ).sort("order", 1).to_list(500)
    return rows


def _out(doc: dict, duplicate: bool = False) -> AppointmentOut:
    return AppointmentOut(
        id=doc["id"], token_label=doc["token_label"], token_no=doc["token_no"],
        doctor_id=doc["doctor_id"], doctor_name=doc["doctor_name"],
        patient_name=doc["patient_name"], phone_masked=doc["phone_masked"],
        status=doc["status"], appt_date=doc["appt_date"], booked_at=doc["booked_at"],
        language=doc.get("language", "en"), source=doc.get("source", "voice"),
        called_at=doc.get("called_at"), started_at=doc.get("started_at"),
        completed_at=doc.get("completed_at"), notes=doc.get("notes", ""), duplicate=duplicate,
    )


@router.post("", response_model=AppointmentOut, status_code=201)
async def book(body: BookingIn):
    doctor = await db.doctors.find_one({"id": body.doctor_id, "active": True})
    if not doctor:
        raise HTTPException(status_code=404, detail="doctor not found")

    name = body.patient_name.strip()
    if len(name) < 2 or len(name) > 80:
        raise HTTPException(status_code=422, detail="please give a valid patient name")
    phone = norm_phone(body.phone)
    date = today_iso()
    settings = await db.clinic_settings.find_one({"id": "settings"}) or {}
    if settings.get("booking_open", True) is False:
        raise HTTPException(status_code=423, detail="online booking is closed right now — please ask at the reception")

    # Idempotent re-book: same patient (phone + name, so family members sharing one phone each get
    # their own token) + same doctor + same day still active → return the existing token.
    existing = await db.appointments.find_one(
        {"patient_phone": phone, "doctor_id": doctor["id"], "appt_date": date,
         "status": {"$in": ACTIVE},
         "patient_name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}})
    if existing:
        return _out(existing, duplicate=True)
    limit = int(settings.get("max_tokens_per_doctor", 0) or 0)
    if limit and await db.appointments.count_documents(
            {"doctor_id": doctor["id"], "appt_date": date, "status": {"$ne": "cancelled"}}) >= limit:
        raise HTTPException(status_code=409, detail="this doctor's tokens are full for today")

    # one patient record per (phone, name) — a family shares the phone, not the record
    patient = await db.patients.find_one(
        {"phone": phone, "name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}})
    if not patient:
        patient = {"id": str(uuid.uuid4()), "name": name, "phone": phone, "created_at": now_utc()}
        await db.patients.insert_one(patient)

    for _attempt in range(3):  # unique index is the final guard; retry on a lost race
        seq = await next_seq(doctor["id"], date)
        appt = _new_appt(doctor, patient, name, phone, date, seq, body)
        try:
            await db.appointments.insert_one(appt)
            return _out(appt)
        except DuplicateKeyError:
            continue
    raise HTTPException(status_code=503, detail="queue busy — please try again")


def _new_appt(doctor: dict, patient: dict, name: str, phone: str, date: str, seq: int, body: BookingIn) -> dict:
    label = f"{initials(doctor['name'])}-{seq}"
    return {
        "id": str(uuid.uuid4()),
        "appt_date": date,
        "doctor_id": doctor["id"],
        "doctor_name": doctor["name"],
        "patient_id": patient["id"],
        "patient_name": name,
        "patient_phone": phone,
        "phone_masked": mask_phone(phone),
        "token_no": seq,
        "token_label": label,
        "order": seq,
        "status": "waiting",
        "language": body.language or "en",
        "source": body.source if body.source in ("voice", "text", "reception") else "voice",
        "booked_at": now_utc(),
        "notes": "",
    }


async def _load_appt(appt_id: str) -> dict:
    doc = await db.appointments.find_one({"id": appt_id})
    if not doc:
        raise HTTPException(status_code=404, detail="appointment not found")
    return doc


@router.get("/{appt_id}", response_model=AppointmentOut)
async def get_appointment(appt_id: str):
    return _out(await _load_appt(appt_id))


@router.get("/{appt_id}/live", response_model=LiveStatus)
async def live_status(appt_id: str):
    doc = await _load_appt(appt_id)
    date = doc["appt_date"]
    rows = await active_rows(doc["doctor_id"], date)
    doctor = await db.doctors.find_one({"id": doc["doctor_id"]})
    avg = max(5, int(doctor.get("avg_consult_mins", 12))) if doctor else 12
    state = await db.queue_states.find_one({"doctor_id": doc["doctor_id"], "date": date})
    paused = bool(state and state.get("paused"))

    now_serving = next((r["token_label"] for r in rows if r["status"] in ("called", "in_consultation")), None)
    current_status = next((r["status"] for r in rows if r["status"] in ("called", "in_consultation")), None)

    if doc["status"] not in ACTIVE:
        position = None
        ahead = 0
        est = None
    else:
        position = next(i + 1 for i, r in enumerate(rows) if r["id"] == doc["id"])
        ahead = position - 1
        est = 0
        for r in rows[: position - 1]:
            if r["status"] == "in_consultation" and r.get("started_at"):
                started = r["started_at"]
                if started.tzinfo is None:
                    started = started.replace(tzinfo=timezone.utc)
                elapsed = (now_utc() - started).total_seconds() / 60
                est += max(1, avg - int(elapsed))
            else:
                est += avg
        est = max(1, est)

    return LiveStatus(
        token_label=doc["token_label"], status=doc["status"], position=position,
        ahead=ahead, est_wait_mins=est, now_serving=now_serving,
        total_active=len(rows), paused=paused, current_patient_status=current_status,
        updated_at=now_utc(),
    )


@router.post("/{appt_id}/cancel")
async def cancel(appt_id: str):
    doc = await _load_appt(appt_id)
    if doc["status"] not in ACTIVE:
        raise HTTPException(status_code=409, detail="appointment is not active")
    await db.appointments.update_one(
        {"id": appt_id, "status": {"$in": ACTIVE}},
        {"$set": {"status": "cancelled", "cancelled_by": "patient",
                  "cancelled_at": now_utc(), "cancel_reason": "cancelled by patient"}})
    return {"ok": True}


@router.post("/{appt_id}/feedback")
async def feedback(appt_id: str, body: FeedbackIn):
    await _load_appt(appt_id)
    await db.feedback.update_one(
        {"appointment_id": appt_id},
        {"$set": {"appointment_id": appt_id, "rating": body.rating, "wait_ok": body.wait_ok,
                  "comment": body.comment[:500], "created_at": now_utc()}},
        upsert=True)
    return {"ok": True}


@router.get("", response_model=list[TrackItem])
async def track_by_phone(phone: str):
    """Public tracker: look up today's active tokens by mobile number."""
    clean = norm_phone(phone)
    date = today_iso()
    docs = await db.appointments.find(
        {"patient_phone": clean, "appt_date": date}).sort("order", 1).to_list(50)
    items: list[TrackItem] = []
    for doc in docs:
        rows = await active_rows(doc["doctor_id"], date) if doc["status"] in ACTIVE else []
        position = next((i + 1 for i, r in enumerate(rows) if r["id"] == doc["id"]), None)
        doctor = await db.doctors.find_one({"id": doc["doctor_id"]})
        avg = max(5, int(doctor.get("avg_consult_mins", 12))) if doctor else 12
        est = position * avg if position else None
        items.append(TrackItem(appointment_id=doc["id"], token_label=doc["token_label"],
                               doctor_name=doc["doctor_name"], status=doc["status"],
                               position=position, est_wait_mins=est))
    return items
