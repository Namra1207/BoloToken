"""Live queue engine for staff: call-next, start/complete/no-show/skip, pause/resume, swap, cancel, analytics."""

import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument

from lib.auth import audit, require_staff
from lib.db import db
from lib.dates import today_iso
from models.models import CancelIn, NotesIn, QueueOut, QueueRow, SwapIn
import os

router = APIRouter(prefix="/queue", tags=["queue"])

ACTIVE = ["waiting", "called", "in_consultation"]
LOCAL_TZ = ZoneInfo(os.environ.get("APP_TZ", "Asia/Kolkata"))


async def scoped_doctor(user: dict, doctor_id: str) -> dict:
    """Layer-2/3 authorization: admins see every queue; a doctor only their own (404 otherwise)."""
    if user["role"] == "admin":
        doc = await db.doctors.find_one({"id": doctor_id})
    else:
        doc = await db.doctors.find_one({"id": doctor_id, "user_id": user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="queue not found")
    return doc


async def _scoped_appt(user: dict, appt_id: str) -> dict:
    appt = await db.appointments.find_one({"id": appt_id})
    if not appt:
        raise HTTPException(status_code=404, detail="appointment not found")
    await scoped_doctor(user, appt["doctor_id"])
    return appt


def _row(doc: dict, position: int | None, now: datetime) -> QueueRow:
    booked = doc["booked_at"]
    if booked.tzinfo is None:
        booked = booked.replace(tzinfo=timezone.utc)
    wait_mins = 0
    if doc["status"] in ACTIVE and doc["status"] != "in_consultation":
        wait_mins = max(0, int((now - booked).total_seconds() / 60))
    return QueueRow(
        id=doc["id"], token_label=doc["token_label"], token_no=doc["token_no"],
        patient_name=doc["patient_name"], phone_masked=doc["phone_masked"],
        status=doc["status"], position=position, booked_at=booked, wait_mins=wait_mins,
        source=doc.get("source", "voice"), language=doc.get("language", "en"),
        notes=doc.get("notes", ""),
    )


@router.get("/{doctor_id}", response_model=QueueOut)
async def get_queue(doctor_id: str, date: str | None = None, user: dict = Depends(require_staff)):
    doctor = await scoped_doctor(user, doctor_id)
    d = date or today_iso()
    now = datetime.now(timezone.utc)
    all_rows = await db.appointments.find({"doctor_id": doctor_id, "appt_date": d}).sort("order", 1).to_list(500)
    active = [r for r in all_rows if r["status"] in ACTIVE]
    state = await db.queue_states.find_one({"doctor_id": doctor_id, "date": d})
    now_serving = next((r["token_label"] for r in active if r["status"] in ("called", "in_consultation")), None)
    rank = {r["id"]: i + 1 for i, r in enumerate(active)}
    rows = []
    for r in all_rows:
        pos = rank.get(r["id"])
        rows.append(_row(r, pos, now))
    return QueueOut(
        doctor_id=doctor_id, doctor_name=doctor["name"], date=d,
        paused=bool(state and state.get("paused")), now_serving=now_serving,
        rows=rows, waiting=sum(1 for r in active if r["status"] == "waiting"),
        completed=sum(1 for r in all_rows if r["status"] == "completed"),
    )


@router.post("/{doctor_id}/call-next")
async def call_next(doctor_id: str, user: dict = Depends(require_staff)):
    await scoped_doctor(user, doctor_id)
    d = today_iso()
    next_waiting = await db.appointments.find_one(
        {"doctor_id": doctor_id, "appt_date": d, "status": "waiting"}, sort=[("order", 1)])
    if not next_waiting:
        raise HTTPException(status_code=409, detail="no patients waiting")
    doc = await db.appointments.find_one_and_update(
        {"id": next_waiting["id"], "status": "waiting"},
        {"$set": {"status": "called", "called_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER)
    if not doc:
        raise HTTPException(status_code=409, detail="queue changed — try again")
    await audit("queue_call_next", actor=user["username"], role=user["role"], target=doc["token_label"])
    return {"ok": True, "called": doc["token_label"], "id": doc["id"]}


@router.post("/{doctor_id}/pause")
async def pause(doctor_id: str, user: dict = Depends(require_staff)):
    await scoped_doctor(user, doctor_id)
    d = today_iso()
    await db.queue_states.update_one(
        {"doctor_id": doctor_id, "date": d},
        {"$set": {"paused": True, "paused_at": datetime.now(timezone.utc)}}, upsert=True)
    await audit("queue_paused", actor=user["username"], role=user["role"], target=doctor_id)
    return {"ok": True, "paused": True}


@router.post("/{doctor_id}/resume")
async def resume(doctor_id: str, user: dict = Depends(require_staff)):
    await scoped_doctor(user, doctor_id)
    d = today_iso()
    await db.queue_states.update_one(
        {"doctor_id": doctor_id, "date": d}, {"$set": {"paused": False}}, upsert=True)
    await audit("queue_resumed", actor=user["username"], role=user["role"], target=doctor_id)
    return {"ok": True, "paused": False}


def _transition(target_status: str, allowed_from: list[str], extra_set: dict | None = None):
    async def handler(appt_id: str, user: dict = Depends(require_staff)):
        appt = await _scoped_appt(user, appt_id)
        doc = await db.appointments.find_one_and_update(
            {"id": appt_id, "status": {"$in": allowed_from}},
            {"$set": {"status": target_status,
                      **{k: (v() if callable(v) else v) for k, v in (extra_set or {}).items()}}},
            return_document=ReturnDocument.AFTER)
        if not doc:
            raise HTTPException(status_code=409,
                                detail=f"patient is not in a state that allows '{target_status}'")
        await audit(f"queue_{target_status}", actor=user["username"], role=user["role"], target=appt["token_label"])
        return {"ok": True, "status": target_status}
    return handler


router.post("/appointments/{appt_id}/start")(
    _transition("in_consultation", ["called"], {"started_at": lambda: datetime.now(timezone.utc)}))
router.post("/appointments/{appt_id}/complete")(
    _transition("completed", ["in_consultation"], {"completed_at": lambda: datetime.now(timezone.utc)}))
router.post("/appointments/{appt_id}/no-show")(
    _transition("no_show", ["waiting", "called"]))
router.post("/appointments/{appt_id}/skip")(
    _transition("skipped", ["waiting", "called"]))


@router.post("/appointments/{appt_id}/cancel")
async def cancel(appt_id: str, body: CancelIn, user: dict = Depends(require_staff)):
    appt = await _scoped_appt(user, appt_id)
    doc = await db.appointments.find_one_and_update(
        {"id": appt_id, "status": {"$in": ACTIVE}},
        {"$set": {"status": "cancelled", "cancelled_by": user["username"],
                  "cancelled_at": datetime.now(timezone.utc), "cancel_reason": body.reason[:300]}})
    if not doc:
        raise HTTPException(status_code=409, detail="appointment is not active")
    await audit("appointment_cancelled", actor=user["username"], role=user["role"],
                target=appt["token_label"], details=body.reason[:300])
    return {"ok": True}


@router.post("/appointments/{appt_id}/notes")
async def set_notes(appt_id: str, body: NotesIn, user: dict = Depends(require_staff)):
    await _scoped_appt(user, appt_id)
    await db.appointments.update_one({"id": appt_id}, {"$set": {"notes": body.notes[:500]}})
    return {"ok": True}


@router.post("/swap")
async def swap(body: SwapIn, user: dict = Depends(require_staff)):
    """Exchange the queue positions of two waiting patients (not move-one-to-the-end)."""
    a = await db.appointments.find_one({"id": body.a_id})
    b = await db.appointments.find_one({"id": body.b_id})
    if not a or not b:
        raise HTTPException(status_code=404, detail="appointment not found")
    await scoped_doctor(user, a["doctor_id"])
    if a["doctor_id"] != b["doctor_id"] or a["appt_date"] != b["appt_date"]:
        raise HTTPException(status_code=400, detail="patients must belong to the same queue")
    if a["status"] != "waiting" or b["status"] != "waiting":
        raise HTTPException(status_code=409, detail="both patients must still be waiting")
    # Guarded swaps: each update only lands while the row is still waiting (conflict-safe).
    res_a = await db.appointments.find_one_and_update(
        {"id": a["id"], "status": "waiting"}, {"$set": {"order": b["order"]}})
    res_b = await db.appointments.find_one_and_update(
        {"id": b["id"], "status": "waiting"}, {"$set": {"order": a["order"]}})
    if not res_a or not res_b:  # rollback the first leg if the second failed
        await db.appointments.update_one({"id": a["id"]}, {"$set": {"order": a["order"]}})
        raise HTTPException(status_code=409, detail="queue changed during swap — try again")
    await audit("queue_swap", actor=user["username"], role=user["role"],
                target=f"{a['token_label']}<->{b['token_label']}")
    return {"ok": True}


@router.get("/{doctor_id}/analytics")
async def analytics(doctor_id: str, user: dict = Depends(require_staff)):
    await scoped_doctor(user, doctor_id)
    today = today_iso()
    match = {"doctor_id": doctor_id}

    def aware(dt: datetime | None) -> datetime | None:
        if dt and dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt

    waits: list[float] = []
    consults: list[float] = []
    async for doc in db.appointments.find({**match, "appt_date": today}):
        booked, called, started, completed = (aware(doc.get(k)) for k in
                                              ("booked_at", "called_at", "started_at", "completed_at"))
        if called and booked:
            waits.append((called - booked).total_seconds() / 60)
        if completed and started:
            consults.append((completed - started).total_seconds() / 60)

    trend = []
    for i in range(6, -1, -1):
        day = (datetime.now(LOCAL_TZ) - timedelta(days=i)).strftime("%Y-%m-%d")
        count = await db.appointments.count_documents({**match, "appt_date": day})
        completed_n = await db.appointments.count_documents({**match, "appt_date": day, "status": "completed"})
        trend.append({"date": day, "count": count, "completed": completed_n})

    hourly = [{"hour": h, "count": 0} for h in range(24)]
    async for doc in db.appointments.find({**match, "appt_date": today}):
        booked = doc["booked_at"]
        if booked.tzinfo is None:
            booked = booked.replace(tzinfo=timezone.utc)
        local = booked.astimezone(LOCAL_TZ)
        hourly[local.hour]["count"] += 1

    total = await db.appointments.count_documents({**match, "appt_date": today})
    no_show = await db.appointments.count_documents({**match, "appt_date": today, "status": "no_show"})

    return {
        "avg_wait_mins": round(sum(waits) / len(waits)) if waits else 0,
        "avg_consult_mins": round(sum(consults) / len(consults)) if consults else 0,
        "no_show_rate": round(no_show * 100 / total) if total else 0,
        "today_total": total,
        "hourly": hourly,
        "trend": trend,
    }
