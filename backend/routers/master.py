"""Admin master controls: one-click clinic-wide actions, permanent doctor deletion and
full appointment editing. Admin-only; every action is audited. Destructive operations are
narrowly filtered and require an explicit confirmation flag from the UI."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import audit, require_admin
from lib.db import db
from lib.dates import today_iso
from models.models import AppointmentAdminUpdate, AppointmentOut, MasterResult
from routers.appointments import _out

router = APIRouter(prefix="/admin", tags=["master"])

ACTIVE = ["waiting", "called", "in_consultation"]
STATUSES = ACTIVE + ["completed", "skipped", "cancelled", "no_show"]


def _now():
    return datetime.now(timezone.utc)


async def _pause_all(paused: bool) -> int:
    d = today_iso()
    docs = await db.doctors.find({"active": True}, {"id": 1}).to_list(200)
    for doc in docs:
        await db.queue_states.update_one({"doctor_id": doc["id"], "date": d},
                                         {"$set": {"paused": paused}}, upsert=True)
    return len(docs)


async def _set_setting(**kv) -> int:
    await db.clinic_settings.update_one({"id": "settings"}, {"$set": kv}, upsert=True)
    return 1


async def _cancel_today(reason: str) -> int:
    res = await db.appointments.update_many(
        {"appt_date": today_iso(), "status": {"$in": ["waiting", "called"]}},
        {"$set": {"status": "cancelled", "cancelled_by": "admin", "cancelled_at": _now(),
                  "cancel_reason": reason}})
    return res.modified_count


async def _complete_in_consult() -> int:
    res = await db.appointments.update_many(
        {"appt_date": today_iso(), "status": "in_consultation"},
        {"$set": {"status": "completed", "completed_at": _now()}})
    return res.modified_count


async def _no_show_called() -> int:
    res = await db.appointments.update_many(
        {"appt_date": today_iso(), "status": "called"}, {"$set": {"status": "no_show"}})
    return res.modified_count


async def _activate_all(active: bool) -> int:
    docs = await db.doctors.find({}, {"id": 1, "user_id": 1}).to_list(500)
    await db.doctors.update_many({}, {"$set": {"active": active}})
    await db.users.update_many({"role": "doctor"}, {"$set": {"active": active}})
    return len(docs)


ACTIONS = {
    "pause_all": (lambda: _pause_all(True), False),
    "resume_all": (lambda: _pause_all(False), False),
    "close_booking": (lambda: _set_setting(booking_open=False), False),
    "open_booking": (lambda: _set_setting(booking_open=True), False),
    "complete_in_consultation": (_complete_in_consult, False),
    "no_show_called": (_no_show_called, True),
    "cancel_all_today": (lambda: _cancel_today("clinic closed by admin"), True),
    "deactivate_all_doctors": (lambda: _activate_all(False), True),
    "activate_all_doctors": (lambda: _activate_all(True), False),
}


@router.post("/master/{action}", response_model=MasterResult)
async def master_action(action: str, confirm: bool = False, user: dict = Depends(require_admin)):
    if action not in ACTIONS:
        raise HTTPException(status_code=404, detail="unknown action")
    fn, destructive = ACTIONS[action]
    if destructive and not confirm:
        raise HTTPException(status_code=428, detail="confirmation required")
    affected = await fn()
    await audit(f"master_{action}", actor=user["username"], role="admin", details=f"affected={affected}")
    return MasterResult(action=action, affected=affected)


@router.delete("/doctors/{doctor_id}/permanent", response_model=MasterResult)
async def delete_doctor(doctor_id: str, confirm: bool = False, user: dict = Depends(require_admin)):
    """Permanently removes one doctor profile and its login. Past appointments keep the doctor's
    name for reports; the doctor's still-active tokens today are cancelled first."""
    if not confirm:
        raise HTTPException(status_code=428, detail="confirmation required")
    doc = await db.doctors.find_one({"id": doctor_id})
    if not doc:
        raise HTTPException(status_code=404, detail="doctor not found")
    cancelled = await db.appointments.update_many(
        {"doctor_id": doctor_id, "status": {"$in": ACTIVE}},
        {"$set": {"status": "cancelled", "cancelled_by": "admin", "cancelled_at": _now(),
                  "cancel_reason": "doctor removed"}})
    await db.doctors.delete_one({"id": doctor_id})
    if doc.get("user_id"):
        await db.users.delete_one({"id": doc["user_id"], "role": "doctor"})
    await audit("doctor_deleted", actor=user["username"], role="admin", target=doc["name"],
                details=f"cancelled_active={cancelled.modified_count}")
    return MasterResult(action="delete_doctor", affected=1)


@router.get("/appointments", response_model=list[AppointmentOut])
async def list_appointments(date: str | None = None, _: dict = Depends(require_admin)):
    docs = await db.appointments.find({"appt_date": date or today_iso()}).sort(
        [("doctor_name", 1), ("order", 1)]).to_list(2000)
    return [_out(d) for d in docs]


@router.put("/appointments/{appt_id}", response_model=AppointmentOut)
async def edit_appointment(appt_id: str, body: AppointmentAdminUpdate, user: dict = Depends(require_admin)):
    doc = await db.appointments.find_one({"id": appt_id})
    if not doc:
        raise HTTPException(status_code=404, detail="appointment not found")
    updates: dict = {}
    if body.patient_name is not None:
        name = body.patient_name.strip()
        if not 2 <= len(name) <= 80:
            raise HTTPException(status_code=422, detail="please give a valid patient name")
        updates["patient_name"] = name
    if body.notes is not None:
        updates["notes"] = body.notes[:500]
    if body.status is not None:
        if body.status not in STATUSES:
            raise HTTPException(status_code=422, detail="unknown status")
        updates["status"] = body.status
        stamp = {"called": "called_at", "in_consultation": "started_at", "completed": "completed_at",
                 "cancelled": "cancelled_at"}.get(body.status)
        if stamp and not doc.get(stamp):
            updates[stamp] = _now()
    if updates:
        await db.appointments.update_one({"id": appt_id}, {"$set": updates})
        await audit("appointment_edited", actor=user["username"], role="admin",
                    target=doc["token_label"], details=", ".join(updates))
    doc.update(updates)
    return _out(doc)
