"""Idempotent demo seed: admin, 4 doctors with logins, clinic settings, demo queue history.
Run: cd /app/backend && python seed.py — safe to re-run. All patient data is fictional."""

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

from lib.auth import hash_password
from lib.db import client, db, ensure_indexes

LOCAL_TZ = timezone(timedelta(hours=5, minutes=30))


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def day_shift(days: int, hour: int, minute: int) -> datetime:
    d = datetime.now(LOCAL_TZ) - timedelta(days=days)
    local = d.replace(hour=hour, minute=minute, second=0, microsecond=0)
    return local.astimezone(timezone.utc)


DOCTORS = [
    {
        "username": "dr.mehta", "password": "mehta123", "name": "Dr. Arjun Mehta",
        "specialization": "General Physician", "avg_consult_mins": 12,
        "start_time": "09:00", "end_time": "13:00", "languages": ["en", "hi", "gu"],
        "about": "General medicine and family care. Speaks English, Hindi and Gujarati.",
        "name_variants": ["mehta", "doctor mehta", "dr mehta", "arjun mehta",
                          "मेहता", "डॉक्टर मेहता", "મહેતા", "ડૉક્ટર મહેતા", "মেহতা"],
    },
    {
        "username": "dr.shah", "password": "shah123", "name": "Dr. Kavita Shah",
        "specialization": "Pediatrician", "avg_consult_mins": 15,
        "start_time": "10:00", "end_time": "14:00", "languages": ["en", "gu", "hi"],
        "about": "Child health, vaccinations and growth check-ups.",
        "name_variants": ["shah", "doctor shah", "dr shah", "kavita shah",
                          "शाह", "શાહ", "ડૉક્ટર શાહ", "শাহ"],
    },
    {
        "username": "dr.mehra", "password": "mehra123", "name": "Dr. Rajesh Mehra",
        "specialization": "Cardiologist", "avg_consult_mins": 18,
        "start_time": "11:00", "end_time": "15:00", "languages": ["en", "hi"],
        "about": "Heart care, BP and diabetes management.",
        "name_variants": ["mehra", "doctor mehra", "dr mehra", "rajesh mehra",
                          "मेहरा", "મેહરા", "মেহরা"],
    },
    {
        "username": "dr.patel", "password": "patel123", "name": "Dr. Priya Patel",
        "specialization": "Dermatologist", "avg_consult_mins": 10,
        "start_time": "17:00", "end_time": "20:00", "languages": ["en", "gu", "hi"],
        "about": "Skin, hair and allergy treatments.",
        "name_variants": ["patel", "doctor patel", "dr patel", "priya patel",
                          "પટેલ", "ડૉક્ટર પટેલ", "पटेल"],
    },
]


def initials(name: str) -> str:
    words = [w for w in name.replace("Dr.", "").split() if w.isalpha()]
    return (words[0][0] + words[-1][0]).upper() if len(words) > 1 else words[0][:2].upper()


async def upsert(collection: str, match: dict, doc: dict) -> dict:
    existing = await db[collection].find_one(match)
    if existing:
        await db[collection].update_one(match, {"$set": {k: v for k, v in doc.items() if k != "id"}})
        existing.update(doc)
        return existing
    await db[collection].insert_one(doc)
    return doc


def date_str(days_ago: int = 0) -> str:
    return (datetime.now(LOCAL_TZ) - timedelta(days=days_ago)).strftime("%Y-%m-%d")


async def seed_day_appointments(doctor: dict, days_ago: int, patients: list[dict], seq_start: int = 1) -> int:
    """Create a realistic day of history: completed visits with wait/consult timestamps."""
    doctor_id, doctor_name = doctor["id"], doctor["name"]
    seq = seq_start
    label = initials(doctor_name)
    for i, p in enumerate(patients):
        booked = day_shift(days_ago, 9 + i // 2, (i % 2) * 25)
        called = booked + timedelta(minutes=8 + (i * 7) % 20)
        started = called + timedelta(minutes=2)
        completed = started + timedelta(minutes=doctor["avg_consult_mins"] + (i % 4) * 3)
        await db.appointments.insert_one({
            "id": str(uuid.uuid4()), "appt_date": date_str(days_ago),
            "doctor_id": doctor_id, "doctor_name": doctor_name,
            "patient_id": p["id"], "patient_name": p["name"], "patient_phone": p["phone"],
            "phone_masked": f"\u2022\u2022\u2022\u2022\u2022{p['phone'][-3:]}",
            "token_no": seq, "token_label": f"{label}-{seq}", "order": seq,
            "status": "completed", "language": p.get("language", "en"), "source": "voice",
            "booked_at": booked, "called_at": called, "started_at": started, "completed_at": completed,
            "notes": "",
        })
        seq += 1
    return seq


from lib.auth import ADMIN_USERNAME, ADMIN_DEFAULT_PASSWORD, migrate_admin  # noqa: E402


async def main() -> None:
    await ensure_indexes()

    await migrate_admin()
    # Create the administrator only once. Never reset an existing password on
    # container restart; doing so would undo a password change made by the admin.
    admin = await db.users.find_one({"username": ADMIN_USERNAME})
    if not admin:
        await db.users.insert_one({
            "id": str(uuid.uuid4()), "role": "admin", "username": ADMIN_USERNAME,
            "name": "Clinic Administrator", "password_hash": hash_password(ADMIN_DEFAULT_PASSWORD),
            "active": True, "created_at": now_utc(),
        })
    else:
        await db.users.update_one({"id": admin["id"]}, {"$set": {
            "role": "admin", "username": ADMIN_USERNAME,
            "name": "Clinic Administrator", "active": True,
        }})

    await upsert("clinic_settings", {"id": "settings"}, {
        "id": "settings", "name": "BoloToken Family Clinic",
        "tagline": "The Queue That Speaks Your Language",
        "address": "12, Nehru Road, Navrangpura, Ahmedabad 380009",
        "phone": "+91 79 4000 1234",
        "opening_hours": "Mon-Sat 9:00-13:00, 17:00-20:00 | Sunday closed",
        "avg_consult_mins": 12,
        "supported_languages": ["en", "hi", "gu", "bn", "ta", "te", "mr", "pa", "kn", "ml",
                                "or", "ur", "as", "ne", "sd", "ks", "kok", "mai", "mni",
                                "sat", "doi", "brx", "bho", "raj", "sa"],
        "whatsapp_enabled": False,
    })

    doctor_docs = []
    for spec in DOCTORS:
        user = await db.users.find_one({"username": spec["username"]})
        if not user:
            user = {"id": str(uuid.uuid4()), "role": "doctor", "username": spec["username"],
                    "name": spec["name"], "password_hash": hash_password(spec["password"]),
                    "active": True, "created_at": now_utc()}
            await db.users.insert_one(user)
        doc = await upsert("doctors", {"user_id": user["id"]}, {
            "id": user["id"],  # deterministic id keeps seed re-runs stable
            "user_id": user["id"], "name": spec["name"],
            "specialization": spec["specialization"], "languages": spec["languages"],
            "avg_consult_mins": spec["avg_consult_mins"], "start_time": spec["start_time"],
            "end_time": spec["end_time"], "weekdays": [0, 1, 2, 3, 4, 5],
            "about": spec["about"], "active": True, "name_variants": spec["name_variants"],
            "created_at": now_utc(),
        })
        doctor_docs.append(doc)

    # Fictional demo patients (obviously fake names — never real patient data)
    phones = ["9000000001", "9000000002", "9000000003", "9000000004", "9000000005",
              "9000000006", "9000000007", "9000000008"]
    names = ["Demo Ramesh Patel", "Demo Sita Desai", "Demo Arun Kumar", "Demo Meera Joshi",
             "Demo Vikram Shah", "Demo Anita Verma", "Demo Prakash Rao", "Demo Hetal Modi"]
    langs = ["gu", "hi", "en", "gu", "hi", "en", "te", "gu"]
    patient_docs = []
    for phone, name, lang in zip(phones, names, langs):
        patient_docs.append(await upsert("patients", {"phone": phone}, {
            "id": phone, "name": name, "phone": phone, "created_at": now_utc(),
            "_demo_language": lang,
        }))

    # Today: a short live queue for the first two doctors
    for doctor, batch in zip(doctor_docs[:2], [patient_docs[:3], patient_docs[3:6]]):
        existing = await db.appointments.count_documents(
            {"doctor_id": doctor["id"], "appt_date": date_str(0)})
        if existing:
            continue
        label = initials(doctor["name"])
        statuses = ["in_consultation", "waiting", "waiting"]
        for i, (p, status) in enumerate(zip(batch, statuses), start=1):
            booked = now_utc() - timedelta(minutes=35 - i * 9)
            row = {
                "id": str(uuid.uuid4()), "appt_date": date_str(0),
                "doctor_id": doctor["id"], "doctor_name": doctor["name"],
                "patient_id": p["id"], "patient_name": p["name"], "patient_phone": p["phone"],
                "phone_masked": f"\u2022\u2022\u2022\u2022\u2022{p['phone'][-3:]}",
                "token_no": i, "token_label": f"{label}-{i}", "order": i,
                "status": status, "language": p.get("_demo_language", "en"), "source": "voice",
                "booked_at": booked, "notes": "",
            }
            if status == "in_consultation":
                row["called_at"] = booked + timedelta(minutes=4)
                row["started_at"] = booked + timedelta(minutes=6)
            await db.appointments.insert_one(row)

    # History for the last 7 days so analytics has real numbers to chart
    for doctor in doctor_docs:
        existing = await db.appointments.count_documents(
            {"doctor_id": doctor["id"], "appt_date": date_str(1)})
        if existing:
            continue
        for days_ago in range(1, 8):
            weekday = (datetime.now(LOCAL_TZ) - timedelta(days=days_ago)).weekday()
            if weekday == 6:  # Sunday closed
                continue
            count = 3 + (days_ago + len(doctor["id"])) % 4
            await seed_day_appointments(doctor, days_ago, patient_docs[:count], seq_start=1)

    # keep the atomic token counters in step with seeded rows
    for doctor in doctor_docs:
        for days_ago in range(0, 8):
            d = date_str(days_ago)
            top = await db.appointments.find_one({"doctor_id": doctor["id"], "appt_date": d}, sort=[("token_no", -1)])
            if top:
                await db.counters.update_one({"_id": f"{doctor['id']}:{d}"},
                                             {"$max": {"seq": int(top["token_no"])}}, upsert=True)

    print("Seed complete:")
    print(f"  admin   -> username {ADMIN_USERNAME} (see memory/test_credentials.md)")
    for spec in DOCTORS:
        print(f"  doctor  -> {spec['username']} / {spec['password']}  ({spec['name']})")


if __name__ == "__main__":
    asyncio.run(main())
