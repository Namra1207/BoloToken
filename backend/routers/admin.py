"""Admin console API: stats, doctor management, settings, audit, voice analytics, CSV reports."""

import csv
import re
import io
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

import os

from lib.auth import audit, hash_password, require_admin
from lib.db import db
from lib.dates import today_iso
from models.models import (ClinicSettings, ClinicSettingsUpdate, DoctorAdminOut,
                           DoctorCreate, DoctorUpdate, PasswordReset)

router = APIRouter(prefix="/admin", tags=["admin"])

ACTIVE = ["waiting", "called", "in_consultation"]
LOCAL_TZ = ZoneInfo(os.environ.get("APP_TZ", "Asia/Kolkata"))


async def get_settings_doc() -> dict:
    doc = await db.clinic_settings.find_one({"id": "settings"})
    if not doc:
        doc = ClinicSettings().model_dump()
        await db.clinic_settings.insert_one(doc)
    return doc


@router.get("/settings", response_model=ClinicSettings)
async def get_settings(_: dict = Depends(require_admin)):
    return ClinicSettings(**{k: v for k, v in (await get_settings_doc()).items() if k in ClinicSettings.model_fields})


@router.put("/settings", response_model=ClinicSettings)
async def put_settings(body: ClinicSettingsUpdate, user: dict = Depends(require_admin)):
    doc = await get_settings_doc()
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    for key in ("logo_data", "favicon_data"):
        img = updates.get(key)
        if img and (not re.match(r"^data:image/(png|jpeg|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,", img)
                    or len(img) > 700_000):
            raise HTTPException(status_code=422, detail="image must be a PNG, JPG, WEBP, SVG or ICO under 500 KB")
    logo = updates.get("logo_data")
    if logo:
        if not re.match(r"^data:image/(png|jpeg|webp|svg\+xml);base64,", logo):
            raise HTTPException(status_code=422, detail="logo must be a PNG, JPG, WEBP or SVG image")
        if len(logo) > 700_000:
            raise HTTPException(status_code=413, detail="logo is too large — keep it under 500 KB")
    if "footer_text" in updates:
        updates["footer_text"] = updates["footer_text"].strip()[:300]
    if "footer_links" in updates:
        links = []
        for link in updates["footer_links"][:8]:
            label, url = link["label"].strip()[:40], link["url"].strip()[:300]
            if not label or not url:
                continue
            # only safe schemes — never javascript: or data: in a public link
            if not re.match(r"^(https?://|tel:|mailto:|/)", url, re.I):
                raise HTTPException(status_code=422, detail=f"link '{label}' must start with https://, tel:, mailto: or /")
            links.append({"label": label, "url": url})
        updates["footer_links"] = links
    if "footer_images" in updates:
        imgs = updates["footer_images"]
        if len(imgs) > 6:
            raise HTTPException(status_code=422, detail="up to 6 footer images")
        for img in imgs:
            if not re.match(r"^data:image/(png|jpeg|webp|svg\+xml);base64,", img["data"]):
                raise HTTPException(status_code=422, detail="footer images must be PNG, JPG, WEBP or SVG")
            if len(img["data"]) > 450_000:
                raise HTTPException(status_code=413, detail="each footer image must be under 300 KB")
            img["alt"] = img.get("alt", "").strip()[:80]
            img["url"] = img.get("url", "").strip()[:300]
            if img["url"] and not re.match(r"^(https?://|tel:|mailto:|/)", img["url"], re.I):
                raise HTTPException(status_code=422, detail="image link must start with https://, tel:, mailto: or /")
    if "dashboard_refresh_secs" in updates:
        updates["dashboard_refresh_secs"] = max(3, min(120, updates["dashboard_refresh_secs"]))
    if "tv_repeat" in updates:
        updates["tv_repeat"] = max(1, min(3, updates["tv_repeat"]))
    if "max_tokens_per_doctor" in updates:
        updates["max_tokens_per_doctor"] = max(0, updates["max_tokens_per_doctor"])
    if "avg_consult_mins" in updates:
        updates["avg_consult_mins"] = max(3, min(120, updates["avg_consult_mins"]))
    await db.clinic_settings.update_one({"id": "settings"}, {"$set": updates}, upsert=True)
    await audit("settings_updated", actor=user["username"], role="admin", details=", ".join(updates.keys()))
    doc.update(updates)
    return ClinicSettings(**{k: v for k, v in doc.items() if k in ClinicSettings.model_fields})


@router.get("/stats")
async def stats(_: dict = Depends(require_admin)):
    today = today_iso()
    by_status: dict[str, int] = {}
    for status in ["waiting", "called", "in_consultation", "completed", "cancelled", "no_show", "skipped"]:
        by_status[status] = await db.appointments.count_documents({"appt_date": today, "status": status})
    total_today = await db.appointments.count_documents({"appt_date": today})

    waits: list[float] = []
    consults: list[float] = []
    async for doc in db.appointments.find({"appt_date": today}):
        def aware(dt):
            if dt and dt.tzinfo is None:
                return dt.replace(tzinfo=timezone.utc)
            return dt
        booked, called, started, completed = (aware(doc.get(k)) for k in
                                              ("booked_at", "called_at", "started_at", "completed_at"))
        if called and booked:
            waits.append((called - booked).total_seconds() / 60)
        if completed and started:
            consults.append((completed - started).total_seconds() / 60)

    doctors = await db.doctors.find({}).to_list(200)
    per_doctor = []
    for doc in doctors:
        per_doctor.append({
            "doctor_id": doc["id"], "name": doc["name"], "active": doc.get("active", True),
            "total": await db.appointments.count_documents({"appt_date": today, "doctor_id": doc["id"]}),
            "waiting": await db.appointments.count_documents(
                {"appt_date": today, "doctor_id": doc["id"], "status": {"$in": ACTIVE}}),
            "completed": await db.appointments.count_documents(
                {"appt_date": today, "doctor_id": doc["id"], "status": "completed"}),
        })

    hourly = [{"hour": h, "count": 0} for h in range(24)]
    async for doc in db.appointments.find({"appt_date": today}, {"booked_at": 1}):
        booked = doc["booked_at"]
        if booked.tzinfo is None:
            booked = booked.replace(tzinfo=timezone.utc)
        hourly[booked.astimezone(LOCAL_TZ).hour]["count"] += 1

    trend = []
    for i in range(6, -1, -1):
        day = (datetime.now(LOCAL_TZ) - timedelta(days=i)).strftime("%Y-%m-%d")
        trend.append({
            "date": day,
            "count": await db.appointments.count_documents({"appt_date": day}),
            "completed": await db.appointments.count_documents({"appt_date": day, "status": "completed"}),
        })

    return {
        "today": {
            "total": total_today, **by_status,
            "waiting_now": by_status.get("waiting", 0) + by_status.get("called", 0),
            "avg_wait_mins": round(sum(waits) / len(waits)) if waits else 0,
            "avg_consult_mins": round(sum(consults) / len(consults)) if consults else 0,
        },
        "doctors_active": sum(1 for d in doctors if d.get("active", True)),
        "per_doctor": per_doctor,
        "hourly": hourly,
        "trend": trend,
    }


@router.get("/voice-analytics")
async def voice_analytics(_: dict = Depends(require_admin)):
    """Voice AI metrics built ONLY from real collected voice_sessions — never fabricated."""
    total = await db.voice_sessions.count_documents({})
    successes = await db.voice_sessions.count_documents({"success": True})
    completed = await db.voice_sessions.count_documents({"booking_completed": True})
    asr_total = await db.voice_sessions.count_documents({"kind": "asr"})
    asr_ok = await db.voice_sessions.count_documents({"kind": "asr", "success": True})

    by_language: dict[str, int] = {}
    async for doc in db.voice_sessions.find({}, {"language": 1}):
        lang = doc.get("language", "unknown")
        by_language[lang] = by_language.get(lang, 0) + 1

    failures: dict[str, int] = {}
    async for doc in db.voice_sessions.find({"success": False}, {"failure_reason": 1}):
        reason = doc.get("failure_reason") or "unknown"
        failures[reason] = failures.get(reason, 0) + 1

    durations: list[int] = []
    async for doc in db.voice_sessions.find({"duration_ms": {"$gt": 0}}, {"duration_ms": 1}):
        durations.append(int(doc["duration_ms"]))

    recent = await db.voice_sessions.find({}).sort("ts", -1).to_list(20)
    return {
        "total_sessions": total,
        "success_rate": round(successes * 100 / total) if total else 0,
        "asr_success_rate": round(asr_ok * 100 / asr_total) if asr_total else 0,
        "booking_completion_rate": round(completed * 100 / total) if total else 0,
        "avg_duration_ms": round(sum(durations) / len(durations)) if durations else 0,
        "by_language": sorted(
            [{"language": k, "count": v} for k, v in by_language.items()],
            key=lambda x: -x["count"])[:25],
        "failures": sorted([{"reason": k, "count": v} for k, v in failures.items()],
                           key=lambda x: -x["count"])[:10],
        "recent": [{
            "ts": r.get("ts"), "language": r.get("language"), "engine": r.get("engine"),
            "kind": r.get("kind"), "success": r.get("success"),
            "failure_reason": r.get("failure_reason", ""),
        } for r in recent],
    }


@router.get("/audit")
async def audit_logs(limit: int = 100, action: str | None = None, _: dict = Depends(require_admin)):
    q = {"action": action} if action else {}
    docs = await db.audit_logs.find(q).sort("ts", -1).to_list(min(limit, 500))
    return [{"ts": d.get("ts"), "actor": d.get("actor"), "role": d.get("role"),
             "action": d.get("action"), "target": d.get("target", ""),
             "details": d.get("details", "")} for d in docs]


# ---------------- doctor management ----------------

@router.get("/doctors", response_model=list[DoctorAdminOut])
async def list_doctors(_: dict = Depends(require_admin)):
    docs = await db.doctors.find({}).sort("name", 1).to_list(200)
    out = []
    for doc in docs:
        user = await db.users.find_one({"id": doc.get("user_id", "")})
        out.append(DoctorAdminOut(
            id=doc["id"], name=doc["name"], specialization=doc.get("specialization", ""),
            languages=doc.get("languages", ["en"]), avg_consult_mins=doc.get("avg_consult_mins", 12),
            start_time=doc.get("start_time", "09:00"), end_time=doc.get("end_time", "13:00"),
            weekdays=doc.get("weekdays", [0, 1, 2, 3, 4, 5]), about=doc.get("about", ""),
            active=doc.get("active", True), name_variants=doc.get("name_variants", []),
            username=user["username"] if user else "", user_id=doc.get("user_id", ""),
        ))
    return out


@router.post("/doctors", response_model=DoctorAdminOut, status_code=201)
async def create_doctor(body: DoctorCreate, user: dict = Depends(require_admin)):
    username = body.username.strip().lower()
    if len(body.name.strip()) < 3:
        raise HTTPException(status_code=422, detail="doctor name is too short")
    if len(body.password) < 4:
        raise HTTPException(status_code=422, detail="password must be at least 4 characters")
    if await db.users.find_one({"username": username}):
        raise HTTPException(status_code=409, detail="that username is already taken")

    user_id = str(uuid.uuid4())
    await db.users.insert_one({
        "id": user_id, "role": "doctor", "username": username, "name": body.name.strip(),
        "password_hash": hash_password(body.password), "active": True, "must_change_password": True,
        "created_at": datetime.now(timezone.utc),
    })
    doc_id = str(uuid.uuid4())
    doc = {
        "id": doc_id, "user_id": user_id, "name": body.name.strip(),
        "specialization": body.specialization, "languages": body.languages,
        "avg_consult_mins": max(5, body.avg_consult_mins), "start_time": body.start_time,
        "end_time": body.end_time, "weekdays": body.weekdays, "about": body.about,
        "active": True, "name_variants": body.name_variants,
        "created_at": datetime.now(timezone.utc),
    }
    await db.doctors.insert_one(doc)
    await audit("doctor_created", actor=user["username"], role="admin", target=body.name)
    return DoctorAdminOut(
        id=doc_id, name=doc["name"], specialization=doc["specialization"],
        languages=doc["languages"], avg_consult_mins=doc["avg_consult_mins"],
        start_time=doc["start_time"], end_time=doc["end_time"], weekdays=doc["weekdays"],
        about=doc["about"], active=True, name_variants=doc["name_variants"],
        username=username, user_id=user_id)


@router.put("/doctors/{doctor_id}", response_model=DoctorAdminOut)
async def update_doctor(doctor_id: str, body: DoctorUpdate, user: dict = Depends(require_admin)):
    doc = await db.doctors.find_one({"id": doctor_id})
    if not doc:
        raise HTTPException(status_code=404, detail="doctor not found")
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    await db.doctors.update_one({"id": doctor_id}, {"$set": updates})
    if "active" in updates:
        await db.users.update_one({"id": doc.get("user_id", "")},
                                  {"$set": {"active": updates["active"]}})
        await audit("doctor_activated" if updates["active"] else "doctor_deactivated",
                    actor=user["username"], role="admin", target=doc["name"])
    else:
        await audit("doctor_updated", actor=user["username"], role="admin", target=doc["name"])
    doc.update(updates)
    user_row = await db.users.find_one({"id": doc.get("user_id", "")})
    return DoctorAdminOut(
        id=doc["id"], name=doc["name"], specialization=doc.get("specialization", ""),
        languages=doc.get("languages", ["en"]), avg_consult_mins=doc.get("avg_consult_mins", 12),
        start_time=doc.get("start_time", "09:00"), end_time=doc.get("end_time", "13:00"),
        weekdays=doc.get("weekdays", [0, 1, 2, 3, 4, 5]), about=doc.get("about", ""),
        active=doc.get("active", True), name_variants=doc.get("name_variants", []),
        username=user_row["username"] if user_row else "", user_id=doc.get("user_id", ""))


@router.post("/doctors/{doctor_id}/reset-password")
async def reset_password(doctor_id: str, body: PasswordReset, user: dict = Depends(require_admin)):
    doc = await db.doctors.find_one({"id": doctor_id})
    if not doc:
        raise HTTPException(status_code=404, detail="doctor not found")
    if len(body.new_password) < 4:
        raise HTTPException(status_code=422, detail="password must be at least 4 characters")
    await db.users.update_one({"id": doc.get("user_id", "")},
                              {"$set": {"password_hash": hash_password(body.new_password),
                                        "must_change_password": True}})
    await audit("doctor_password_reset", actor=user["username"], role="admin", target=doc["name"])
    return {"ok": True}


@router.delete("/doctors/{doctor_id}")
async def deactivate_doctor(doctor_id: str, user: dict = Depends(require_admin)):
    """Soft-deactivate (history must survive); reactivate via PUT active=true."""
    doc = await db.doctors.find_one({"id": doctor_id})
    if not doc:
        raise HTTPException(status_code=404, detail="doctor not found")
    await db.doctors.update_one({"id": doctor_id}, {"$set": {"active": False}})
    await db.users.update_one({"id": doc.get("user_id", "")}, {"$set": {"active": False}})
    await audit("doctor_deactivated", actor=user["username"], role="admin", target=doc["name"])
    return {"ok": True}


# ---------------- CSV reports ----------------

def _csv_response(filename: str, header: list[str], rows: list[list]) -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    writer.writerows(rows)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"})


def _ist(dt: datetime | None) -> str:
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(LOCAL_TZ).strftime("%H:%M")


@router.get("/export/appointments.csv")
async def export_appointments(date: str | None = None, _: dict = Depends(require_admin)):
    d = date or today_iso()
    docs = await db.appointments.find({"appt_date": d}).sort([("doctor_id", 1), ("order", 1)]).to_list(2000)
    rows = []
    for doc in docs:
        booked = doc["booked_at"]
        if booked.tzinfo is None:
            booked = booked.replace(tzinfo=timezone.utc)
        wait = ""
        if doc.get("called_at"):
            called = doc["called_at"]
            if called.tzinfo is None:
                called = called.replace(tzinfo=timezone.utc)
            wait = str(int((called - booked).total_seconds() / 60))
        rows.append([doc["token_label"], doc["doctor_name"], doc["patient_name"],
                     doc["phone_masked"], doc["status"], _ist(doc["booked_at"]),
                     _ist(doc.get("called_at")), _ist(doc.get("started_at")),
                     _ist(doc.get("completed_at")), wait, doc.get("source", ""),
                     doc.get("language", "")])
    return _csv_response(f"appointments-{d}.csv",
                         ["token", "doctor", "patient", "phone", "status", "booked",
                          "called", "started", "completed", "wait_mins", "source", "language"],
                         rows)


@router.get("/export/queue-report.csv")
async def export_queue_report(date: str | None = None, _: dict = Depends(require_admin)):
    d = date or today_iso()
    doctors = await db.doctors.find({}).to_list(200)
    rows = []
    for doc in doctors:
        base = {"appt_date": d, "doctor_id": doc["id"]}
        total = await db.appointments.count_documents(base)
        if total == 0:
            continue
        waits: list[float] = []
        consults: list[float] = []
        async for a in db.appointments.find(base):
            def aware(dt):
                if dt and dt.tzinfo is None:
                    return dt.replace(tzinfo=timezone.utc)
                return dt
            booked, called, started, completed = (aware(a.get(k)) for k in
                                                  ("booked_at", "called_at", "started_at", "completed_at"))
            if called and booked:
                waits.append((called - booked).total_seconds() / 60)
            if completed and started:
                consults.append((completed - started).total_seconds() / 60)
        rows.append([
            doc["name"], doc.get("specialization", ""), total,
            await db.appointments.count_documents({**base, "status": "completed"}),
            await db.appointments.count_documents({**base, "status": {"$in": ACTIVE}}),
            await db.appointments.count_documents({**base, "status": "cancelled"}),
            await db.appointments.count_documents({**base, "status": "no_show"}),
            round(sum(waits) / len(waits)) if waits else 0,
            round(sum(consults) / len(consults)) if consults else 0,
        ])
    return _csv_response(f"queue-report-{d}.csv",
                         ["doctor", "specialization", "total", "completed", "waiting",
                          "cancelled", "no_show", "avg_wait_mins", "avg_consult_mins"],
                         rows)
