"""Public waiting-room TV display. Shows tokens only — never patient names or phone numbers."""

from datetime import datetime, timezone

from fastapi import APIRouter

from lib.db import db
from lib.dates import today_iso
from models.models import Branding, DisplayCall, DisplayDoctor, DisplayOut

router = APIRouter(prefix="/display", tags=["display"])

ACTIVE = ["waiting", "called", "in_consultation"]


@router.get("/branding", response_model=Branding)
async def branding():
    """Public clinic branding (name, tagline, admin-uploaded logo) for every page header."""
    s = await db.clinic_settings.find_one({"id": "settings"}) or {}
    return Branding(name=s.get("name", "BoloToken Clinic"),
                    tagline=s.get("tagline", "The Queue That Speaks Your Language"),
                    logo_data=s.get("logo_data", ""), favicon_data=s.get("favicon_data", ""), show_footer=s.get("show_footer", True),
                    footer_text=s.get("footer_text", "BoloToken Clinic · The Queue That Speaks Your Language"),
                    footer_links=s.get("footer_links", []), footer_images=s.get("footer_images", []))


@router.get("", response_model=DisplayOut)
async def display():
    date = today_iso()
    settings = await db.clinic_settings.find_one({"id": "settings"}) or {}
    doctors = await db.doctors.find({"active": True}).sort("name", 1).to_list(100)
    out: list[DisplayDoctor] = []
    for doc in doctors:
        rows = await db.appointments.find(
            {"doctor_id": doc["id"], "appt_date": date, "status": {"$in": ACTIVE}},
            {"_id": 0, "token_label": 1, "status": 1, "language": 1, "called_at": 1}).sort("order", 1).to_list(300)
        state = await db.queue_states.find_one({"doctor_id": doc["id"], "date": date})
        serving = next((r for r in rows if r["status"] in ("called", "in_consultation")), None)
        out.append(DisplayDoctor(
            doctor_id=doc["id"], doctor_name=doc["name"], specialization=doc.get("specialization", ""),
            paused=bool(state and state.get("paused")),
            now_serving=DisplayCall(doctor_id=doc["id"], doctor_name=doc["name"],
                                    token_label=serving["token_label"], status=serving["status"],
                                    language=serving.get("language", "en"),
                                    called_at=serving.get("called_at")) if serving else None,
            up_next=[r["token_label"] for r in rows if r["status"] == "waiting"][:4],
            waiting=sum(1 for r in rows if r["status"] == "waiting"),
        ))
    return DisplayOut(
        clinic_name=settings.get("name", "BoloToken Clinic"),
        ticker=settings.get("tv_ticker", ""),
        announce_english=settings.get("tv_announce_english", True),
        repeat=max(1, min(3, int(settings.get("tv_repeat", 1) or 1))),
        doctors=out, updated_at=datetime.now(timezone.utc))
