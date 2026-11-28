"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "status_checks": [IndexModel([("timestamp", DESCENDING)], name="timestamp_desc")],
    "users": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("username", ASCENDING)], name="username", unique=True),
    ],
    "doctors": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("user_id", ASCENDING)], name="user_id"),
    ],
    "patients": [
        IndexModel([("phone", ASCENDING), ("name", ASCENDING)], name="phone_name"),
    ],
    "appointments": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("doctor_id", ASCENDING), ("appt_date", ASCENDING), ("order", ASCENDING)],
                   name="queue_order"),
        IndexModel([("doctor_id", ASCENDING), ("appt_date", ASCENDING), ("token_no", ASCENDING)],
                   name="doctor_day_token", unique=True),
        IndexModel([("patient_phone", ASCENDING), ("appt_date", ASCENDING)], name="phone_day"),
        IndexModel([("appt_date", DESCENDING)], name="date_desc"),
    ],
    "queue_states": [
        IndexModel([("doctor_id", ASCENDING), ("date", ASCENDING)], name="doctor_date", unique=True),
    ],
    "counters": [IndexModel([("_id", ASCENDING)], name="_id")],
    "clinic_settings": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "voice_sessions": [
        IndexModel([("ts", DESCENDING)], name="ts_desc"),
        IndexModel([("kind", ASCENDING), ("success", ASCENDING)], name="kind_success"),
    ],
    "translation_overrides": [
        IndexModel([("language", ASCENDING), ("key", ASCENDING)], name="lang_key", unique=True),
    ],
    "voice_tests": [IndexModel([("ts", DESCENDING)], name="ts_desc")],
    "audit_logs": [IndexModel([("ts", DESCENDING)], name="ts_desc")],
    "feedback": [IndexModel([("appointment_id", ASCENDING)], name="appt", unique=True)],
}


async def ensure_indexes() -> None:
    # migration: patients were once unique per phone; families now share one phone
    try:
        if "phone" in await db.patients.index_information():
            await db.patients.drop_index("phone")
    except Exception as exc:
        logger.error("patients legacy index migration: %s", exc)
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
