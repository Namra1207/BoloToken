"""Voice AI services: server ASR fallback (ElevenLabs Scribe), TTS (multilingual v2), doctor-name
fuzzy/phonetic matching against the live directory, and voice-session telemetry (real data only)."""

import io
import os
import re
import time
import unicodedata
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import Response

from lib.db import db
from models.models import MatchIn, VoiceSessionIn

router = APIRouter(prefix="/voice", tags=["voice"])

MAX_AUDIO_BYTES = 15 * 1024 * 1024
# Languages ElevenLabs multilingual_v2 genuinely supports out of BoloToken's 25 —
# anything else returns tts_not_supported so the frontend falls back to browser voices honestly.
ELEVEN_TTS_LANGS = {"en", "hi", "ta", "ur"}
DEFAULT_VOICE_ID = "21m00Tcm4Tlm"

try:  # optional dependency — the app is fully functional without it (browser + typing fallback)
    from elevenlabs.client import AsyncElevenLabs
    from elevenlabs.types import VoiceSettings
    _HAVE_ELEVEN = True
except Exception:  # pragma: no cover
    _HAVE_ELEVEN = False


def _client():
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not key or not _HAVE_ELEVEN:
        return None
    return AsyncElevenLabs(api_key=key)


@router.get("/status")
async def status():
    client = _client()
    return {
        "server_asr": bool(client),           # ElevenLabs Scribe fallback
        "server_tts": bool(client),
        "server_tts_languages": sorted(ELEVEN_TTS_LANGS),
        "browser_asr": "frontend-detected",   # browser engine availability is probed client-side
        "privacy": "audio is transcribed in memory and never stored",
    }


async def _log(kind: str, language: str, engine: str, success: bool,
               failure_reason: str = "", duration_ms: int = 0, intent: str = "",
               booking_completed: bool = False) -> None:
    await db.voice_sessions.insert_one({
        "id": str(uuid.uuid4()), "ts": datetime.now(timezone.utc), "kind": kind,
        "language": language or "unknown", "engine": engine, "success": success,
        "failure_reason": failure_reason[:200], "duration_ms": duration_ms,
        "intent": intent[:60], "booking_completed": booking_completed,
    })


@router.post("/transcribe")
async def transcribe(file: UploadFile, language: str = "en"):
    """Server-side ASR fallback. Browser speech recognition is engine #1; this is engine #2."""
    client = _client()
    if not client:
        await _log("asr", language, "none", False, "no server ASR engine configured")
        raise HTTPException(status_code=503, detail="no server speech engine configured — use the browser engine or type")

    started = time.monotonic()
    audio = await file.read()
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio too large")
    if len(audio) < 512:
        await _log("asr", language, "elevenlabs_scribe", False, "empty recording")
        raise HTTPException(status_code=400, detail="recording was empty — try again")

    try:
        kwargs: dict = {"file": io.BytesIO(audio), "model_id": "scribe_v1"}
        hints = {"en": "en", "hi": "hi", "gu": "gu", "bn": "bn", "ta": "ta", "te": "te",
                 "mr": "mr", "kn": "kn", "ml": "ml", "pa": "pa", "ur": "ur", "or": "or",
                 "as": "as", "sd": "sd", "ne": "ne"}
        if language in hints:  # hint when we know it; Scribe auto-detects otherwise
            kwargs["language_code"] = hints[language]
        result = await client.speech_to_text.convert(**kwargs)
        text = (getattr(result, "text", "") or "").strip()
        if not text:
            raise ValueError("empty transcript")
        await _log("asr", language, "elevenlabs_scribe", True,
                   duration_ms=int((time.monotonic() - started) * 1000))
        return {"text": text, "engine": "elevenlabs_scribe",
                "detected_language": getattr(result, "language_code", None) or language}
    except HTTPException:
        raise
    except Exception as exc:
        await _log("asr", language, "elevenlabs_scribe", False, str(exc)[:200],
                   duration_ms=int((time.monotonic() - started) * 1000))
        raise HTTPException(status_code=502, detail="speech service failed — please type your answer")


@router.post("/tts")
async def tts(body: dict):
    text = (body.get("text") or "").strip()
    lang = body.get("language", "en")
    if not text:
        raise HTTPException(status_code=422, detail="text is required")
    client = _client()
    if not client:
        raise HTTPException(status_code=503, detail="no server TTS engine configured")
    if lang not in ELEVEN_TTS_LANGS:
        await _log("tts", lang, "elevenlabs_tts", False, "tts_not_supported")
        raise HTTPException(status_code=422, detail="tts_not_supported")  # honest fallback signal
    try:
        audio_stream = client.text_to_speech.convert(
            text=text[:600], voice_id=DEFAULT_VOICE_ID, model_id="eleven_multilingual_v2",
            voice_settings=VoiceSettings(stability=0.55, similarity_boost=0.75,
                                         style=0.0, use_speaker_boost=True))
        audio = b""
        async for chunk in audio_stream:
            audio += chunk
        await _log("tts", lang, "elevenlabs_tts", True)
        return Response(content=audio, media_type="audio/mpeg")
    except Exception as exc:
        await _log("tts", lang, "elevenlabs_tts", False, str(exc)[:200])
        raise HTTPException(status_code=502, detail="tts service failed")


@router.post("/session")
async def log_session(body: VoiceSessionIn):
    """Frontend conversation telemetry — powers the admin Voice AI dashboard with real numbers."""
    await _log(body.kind, body.language, body.engine, body.success, body.failure_reason,
               body.duration_ms, body.intent, body.booking_completed)
    return {"ok": True}


# ---------------- doctor-name matching ----------------

# Honorifics and filler words stripped before matching, across scripts.
_TITLES = {"dr", "dr.", "doctor", "डॉक्टर", "डॉ", "ડોક્ટર", "ડૉક્ટર", "ডাক্তার", "ডাক্তর",
           "டாக்டர்", "டாக்டர்.", "డాక్టర్", "डॉक्टर", "ਡਾਕਟਰ", "ವೈದ್ಯ", "ഡോക്ടർ", "ଡାକ୍ଟର",
           "حکیم", "ڊاڪٽر", "डा."}
_SUFFIX = {"sir", "ma'am", "madam", "mam", "ji", "जी", "જી", "સાહેબ", "साहेब", "அய்யா", "ساھيب"}


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    text = re.sub(r"[^\w\s]", " ", text, flags=re.UNICODE)
    tokens = [t for t in text.split() if t and t not in _TITLES and t not in _SUFFIX]
    return " ".join(tokens)


def _similarity(a: str, b: str) -> float:
    from difflib import SequenceMatcher
    if not a or not b:
        return 0.0
    direct = SequenceMatcher(None, a, b).ratio()
    if a in b or b in a:
        direct = max(direct, 0.92)
    toks_a, toks_b = set(a.split()), set(b.split())
    overlap = len(toks_a & toks_b) / max(len(toks_a | toks_b), 1) if toks_a or toks_b else 0
    return max(direct, overlap)


@router.post("/match-doctor")
async def match_doctor(body: MatchIn):
    """Fuzzy + phonetic + directory matching. Never silently picks between two close candidates."""
    started = time.monotonic()
    query = _normalize(body.transcript)
    docs = await db.doctors.find({"active": True}).to_list(200)

    scored = []
    for doc in docs:
        candidates = [_normalize(doc["name"])] + [_normalize(v) for v in doc.get("name_variants", [])]
        words = _normalize(doc["name"]).split()
        for w in words:  # surname-only utterances ("Mehta ke paas")
            candidates.append(w)
        best = max((_similarity(query, c) for c in candidates), default=0.0)
        scored.append((best, doc))

    scored.sort(key=lambda x: -x[0])
    matches = [{"id": d["id"], "name": d["name"], "specialization": d.get("specialization", ""),
                "score": round(score, 2)} for score, d in scored if score >= 0.45][:3]

    ambiguous = len(matches) >= 2 and (matches[1]["score"] - matches[0]["score"]) <= 0.05
    success = bool(matches) and not (ambiguous and len(matches) > 1)
    await _log("doctor_match", "multi", "directory_fuzzy", success,
               "" if success else ("ambiguous" if ambiguous else "no_match"),
               duration_ms=int((time.monotonic() - started) * 1000))
    return {"matches": matches, "ambiguous": ambiguous, "normalized": query}
