"""Voice AI API: modular STT/TTS through SpeechEngineManager, doctor-name matching against the
live directory, telemetry (real data only) and the admin speech-testing lab (WER/CER)."""

import re
import time
import unicodedata
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from fastapi.responses import Response

from lib.auth import require_admin
from lib.db import db
from lib.speech import (MODEL_CATALOG, cer, manager, monitor, reset_eleven_flag, stt_hint, wer,
                        _ELEVEN_BAD)
from models.models import MatchIn, TtsIn, VoiceSessionIn, VoiceTestIn, VoiceTestOut

router = APIRouter(prefix="/voice", tags=["voice"])

MAX_AUDIO_BYTES = 15 * 1024 * 1024
_hits: dict[str, list[float]] = {}


def _throttle(request: Request, bucket: str, limit: int) -> None:
    """Public voice endpoints call paid engines — cap each client to `limit` calls per minute."""
    ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (
        request.client.host if request.client else "?")
    now = time.monotonic()
    key = f"{bucket}:{ip}"
    window = [t for t in _hits.get(key, []) if now - t < 60]
    if len(window) >= limit:
        raise HTTPException(status_code=429, detail="too many voice requests — please wait a minute")
    window.append(now)
    _hits[key] = window
    if len(_hits) > 5000:  # bound memory
        _hits.clear()
MIN_AUDIO_BYTES = 1200


@router.get("/status")
async def status():
    tts = manager.tts_languages()
    default = manager.default_stt()
    return {
        "server_asr": default is not None,
        "default_stt": default,
        "stt_engines": manager.stt_status(),
        "server_tts": bool(tts["premium"] or tts["basic"]),
        "server_tts_languages": tts["premium"],      # native-sounding voices
        "basic_tts_languages": tts["basic"],          # intelligible, English-accented
        "elevenlabs_problem": _ELEVEN_BAD["reason"],
        "privacy": "audio is transcribed in memory and never stored",
    }


@router.get("/catalog")
async def catalog():
    installed = {e["id"]: e["available"] for e in manager.stt_status()}
    installed.update({"elevenlabs_tts": manager.tts["premium"].available(),
                      "edge_tts": manager.tts["natural"].available(),
                      "openai_tts": manager.tts["basic"].available(), "browser_tts": True,
                      "web_speech": True})
    return [{**m, "installed": bool(installed.get(m["id"], False)),
             "status": m.get("status", "Integrated")} for m in MODEL_CATALOG]


async def _doctor_prompt() -> str:
    docs = await db.doctors.find({"active": True}, {"name": 1, "specialization": 1}).to_list(50)
    names = ", ".join(d["name"] for d in docs)
    return f"Clinic booking. Doctors: {names}. Token, appointment, phone number."


@router.post("/transcribe")
async def transcribe(request: Request, file: UploadFile, language: str = "en", engine: str = "auto"):
    """Server STT with automatic fallback across engines. Returns 422 when nothing was heard."""
    _throttle(request, "stt", 40)
    if int(request.headers.get("content-length", "0") or 0) > MAX_AUDIO_BYTES + 4096:
        raise HTTPException(status_code=413, detail="audio too large")
    audio = await file.read(MAX_AUDIO_BYTES + 1)
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio too large")
    if len(audio) < MIN_AUDIO_BYTES:
        raise HTTPException(status_code=422, detail="recording was empty — try again")
    try:
        out = await manager.transcribe(audio, file.filename or "speech.webm", language, engine,
                                       await _doctor_prompt())
    except LookupError:
        raise HTTPException(status_code=503, detail="no server speech engine configured — use the browser engine or type")
    hint, _ = stt_hint(language)
    out["language_hint"] = hint
    return out


@router.post("/tts")
async def tts(body: TtsIn, request: Request):
    _throttle(request, "tts", 60)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="text is required")
    try:
        audio, engine = await manager.synth(text[:600], body.language, body.tier)
    except LookupError:
        raise HTTPException(status_code=422, detail="tts_not_supported")  # honest fallback signal
    return Response(content=audio, media_type="audio/mpeg", headers={"X-TTS-Engine": engine})


@router.post("/session")
async def log_session(body: VoiceSessionIn):
    """Frontend conversation telemetry — powers the admin Voice AI dashboard with real numbers."""
    await monitor(body.kind, body.language, body.engine, body.success, body.failure_reason,
                  body.duration_ms, body.intent, body.booking_completed)
    return {"ok": True}


@router.post("/recheck")
async def recheck(_: dict = Depends(require_admin)):
    """Clear a cached provider rejection after the admin saved a new key."""
    reset_eleven_flag()
    return await status()


# ---------------- speech testing lab (admin) ----------------

@router.post("/tests", response_model=VoiceTestOut, status_code=201)
async def add_test(body: VoiceTestIn, user: dict = Depends(require_admin)):
    if not body.reference.strip():
        raise HTTPException(status_code=422, detail="reference sentence is required")
    doc = {
        "id": str(uuid.uuid4()), "ts": datetime.now(timezone.utc), "language": body.language,
        "engine": body.engine, "category": body.category, "environment": body.environment,
        "speaker": body.speaker, "reference": body.reference.strip()[:500],
        "hypothesis": body.hypothesis.strip()[:500], "latency_ms": body.latency_ms,
        "wer": wer(body.reference, body.hypothesis), "cer": cer(body.reference, body.hypothesis),
        "detected_ok": body.detected_ok, "naturalness": body.naturalness, "tester": user["username"],
    }
    await db.voice_tests.insert_one(doc)
    return VoiceTestOut(**{k: v for k, v in doc.items() if k in VoiceTestOut.model_fields})


@router.get("/tests", response_model=list[VoiceTestOut])
async def list_tests(_: dict = Depends(require_admin)):
    docs = await db.voice_tests.find({}).sort("ts", -1).to_list(300)
    return [VoiceTestOut(**{k: v for k, v in d.items() if k in VoiceTestOut.model_fields}) for d in docs]


@router.delete("/tests/{test_id}")
async def delete_test(test_id: str, _: dict = Depends(require_admin)):
    await db.voice_tests.delete_one({"id": test_id})
    return {"ok": True}


WER_PASS = 0.25
MIN_SAMPLES = 10


@router.get("/tests/summary")
async def tests_summary(_: dict = Depends(require_admin)):
    """Per language+engine averages. A language 'passes' only with ≥10 samples and WER ≤ 25%."""
    groups: dict[tuple, list[dict]] = {}
    async for d in db.voice_tests.find({}):
        groups.setdefault((d["language"], d["engine"]), []).append(d)
    out = []
    for (lang, eng), rows in sorted(groups.items()):
        n = len(rows)
        avg = lambda k: round(sum(r[k] for r in rows) / n, 3)  # noqa: E731
        det = [r["detected_ok"] for r in rows if r.get("detected_ok") is not None]
        nat = [r["naturalness"] for r in rows if r.get("naturalness")]
        out.append({"language": lang, "engine": eng, "samples": n, "avg_wer": avg("wer"),
                    "avg_cer": avg("cer"), "avg_latency_ms": int(avg("latency_ms")),
                    "detection_accuracy": round(sum(det) / len(det), 2) if det else None,
                    "avg_naturalness": round(sum(nat) / len(nat), 1) if nat else None,
                    "passes": n >= MIN_SAMPLES and avg("wer") <= WER_PASS})
    return {"threshold_wer": WER_PASS, "min_samples": MIN_SAMPLES, "rows": out}


# ---------------- doctor-name matching ----------------

_TITLES = {"dr", "dr.", "doctor", "डॉक्टर", "डॉ", "ડોક્ટર", "ડૉક્ટર", "ডাক্তার", "ডাক্তর",
           "டாக்டர்", "டாக்டர்.", "డాక్టర్", "ਡਾਕਟਰ", "ವೈದ್ಯ", "ഡോക്ടർ", "ଡାକ୍ଟର",
           "حکیم", "ڊاڪٽर", "डा.", "ڈاکٹر", "डाकटर", "डॉकटर", "डा", "डाकटर", "वैदय"}
_SUFFIX = {"sir", "ma'am", "madam", "mam", "ji", "जी", "જી", "સાહેબ", "साहेब", "அய்யா", "ساھيب",
           "अवरननु", "अवर", "अवरु", "पासे", "ने", "को", "के", "पास"}


def _to_deva(text: str) -> str:
    """Brahmic scripts share one Unicode layout, so Kannada/Gujarati/Bengali/Tamil… letters map
    onto Devanagari by offset — lets "ಮೆಹ್ತಾ" or "મહેતા" match the stored "मेहता"."""
    out = []
    for ch in text:
        cp = ord(ch)
        out.append(chr(0x0900 + (cp & 0x7F)) if 0x0980 <= cp <= 0x0D7F else ch)
    return "".join(out).replace("\u094d", "")  # drop virama: "मेह्ता" ≈ "मेहता"


def _normalize(text: str) -> str:
    text = _to_deva(unicodedata.normalize("NFKC", text or "").lower())
    # keep letters, digits AND combining vowel signs (matras) — a plain \w regex splits "मेहता"
    text = "".join(ch if (ch.isalnum() or ch.isspace() or unicodedata.category(ch)[0] == "M") else " "
                   for ch in text)
    tokens = [t for t in text.split() if t and t not in _TITLES and t not in _SUFFIX]
    return " ".join(tokens)


def _similarity(a: str, b: str) -> float:
    from difflib import SequenceMatcher
    if not a or not b:
        return 0.0
    direct = SequenceMatcher(None, a, b).ratio()
    if min(len(a), len(b)) >= 3 and (a in b or b in a):
        direct = max(direct, 0.92)
    toks_a, toks_b = set(a.split()), set(b.split())
    overlap = len(toks_a & toks_b) / max(len(toks_a | toks_b), 1) if toks_a or toks_b else 0
    # best single-token similarity — "mehta ke paas jana hai" still finds "mehta"
    tok = max((SequenceMatcher(None, x, y).ratio() for x in toks_a for y in toks_b
               if len(x) > 2 and len(y) > 2), default=0)
    return max(direct, overlap, tok * 0.95)


@router.post("/match-doctor")
async def match_doctor(body: MatchIn):
    """Fuzzy + phonetic + directory matching. Never silently picks between two close candidates."""
    started = time.monotonic()
    query = _normalize(body.transcript)
    docs = await db.doctors.find({"active": True}).to_list(200)

    scored = []
    for doc in docs:
        candidates = [_normalize(doc["name"])] + [_normalize(v) for v in doc.get("name_variants", [])]
        candidates += _normalize(doc["name"]).split()
        best = max((_similarity(query, c) for c in candidates), default=0.0)
        scored.append((best, doc))

    scored.sort(key=lambda x: -x[0])
    matches = [{"id": d["id"], "name": d["name"], "specialization": d.get("specialization", ""),
                "score": round(score, 2)} for score, d in scored if score >= 0.6][:3]

    ambiguous = len(matches) >= 2 and (matches[0]["score"] - matches[1]["score"]) <= 0.05
    success = bool(matches) and not ambiguous
    await monitor("doctor_match", "multi", "directory_fuzzy", success,
                  "" if success else ("ambiguous" if ambiguous else "no_match"),
                  duration_ms=int((time.monotonic() - started) * 1000))
    return {"matches": matches, "ambiguous": ambiguous, "normalized": query}
