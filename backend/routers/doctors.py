"""Public doctor directory — patients use this to pick a doctor by voice, text, or tap."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from lib.db import db
from models.models import DoctorPublic
from lib.dates import today_iso

router = APIRouter(prefix="/doctors", tags=["doctors"])

ACTIVE = ["waiting", "called", "in_consultation"]


def _pub(doc: dict, waiting: int = 0, paused: bool = False) -> DoctorPublic:
    return DoctorPublic(
        id=doc["id"], name=doc["name"], specialization=doc.get("specialization", ""),
        languages=doc.get("languages", ["en"]), avg_consult_mins=doc.get("avg_consult_mins", 12),
        start_time=doc.get("start_time", "09:00"), end_time=doc.get("end_time", "13:00"),
        weekdays=doc.get("weekdays", [0, 1, 2, 3, 4, 5]), about=doc.get("about", ""),
        active=doc.get("active", True), waiting_today=waiting, paused=paused,
        name_variants=doc.get("name_variants", []),
    )


@router.get("", response_model=list[DoctorPublic])
async def list_doctors():
    today = today_iso()
    docs = await db.doctors.find({"active": True}).sort("name", 1).to_list(200)
    out = []
    for doc in docs:
        waiting = await db.appointments.count_documents(
            {"doctor_id": doc["id"], "appt_date": today, "status": {"$in": ACTIVE}})
        state = await db.queue_states.find_one({"doctor_id": doc["id"], "date": today})
        out.append(_pub(doc, waiting=waiting, paused=bool(state and state.get("paused"))))
    return out


@router.get("/{doctor_id}", response_model=DoctorPublic)
async def get_doctor(doctor_id: str):
    doc = await db.doctors.find_one({"id": doctor_id, "active": True})
    if not doc:
        raise HTTPException(status_code=404, detail="doctor not found")
    today = today_iso()
    waiting = await db.appointments.count_documents(
        {"doctor_id": doctor_id, "appt_date": today, "status": {"$in": ACTIVE}})
    state = await db.queue_states.find_one({"doctor_id": doctor_id, "date": today})
    return _pub(doc, waiting=waiting, paused=bool(state and state.get("paused")))
