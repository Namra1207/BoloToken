"""Kannada and Gujarati voice round trip: POST /api/voice/tts {language:'kn'|'gu'} must return
edge_tts audio; transcribing that audio back must yield text containing the doctor's name in the
right script. /api/voice/status must advertise kn and gu as server_tts_languages. match-doctor
must resolve Kannada/Gujarati spellings of "Dr. Mehta" unambiguously."""

import httpx
import pytest

from .conftest import api_url


@pytest.mark.asyncio
async def test_status_lists_kannada_and_gujarati():
    async with httpx.AsyncClient(timeout=30.0) as c:
        r = await c.get(api_url("/voice/status"))
        assert r.status_code == 200, r.text
        langs = r.json()["server_tts_languages"]
        assert "kn" in langs, langs
        assert "gu" in langs, langs


@pytest.mark.asyncio
async def test_tts_then_transcribe_kannada_roundtrip():
    text = "ನನಗೆ ಇಂದು ಡಾಕ್ಟರ್ ಮೆಹ್ತಾ ಅವರನ್ನು ನೋಡಬೇಕು"
    async with httpx.AsyncClient(timeout=60.0) as c:
        tts_resp = await c.post(api_url("/voice/tts"), json={"text": text, "language": "kn"})
        assert tts_resp.status_code == 200, tts_resp.text
        assert tts_resp.headers.get("x-tts-engine") == "edge_tts", tts_resp.headers
        audio = tts_resp.content
        assert len(audio) > 1200, f"suspiciously small audio: {len(audio)} bytes"

        files = {"file": ("speech.mp3", audio, "audio/mpeg")}
        tr_resp = await c.post(api_url("/voice/transcribe"), params={"language": "kn", "engine": "auto"}, files=files)
        assert tr_resp.status_code == 200, tr_resp.text
        body = tr_resp.json()
        transcript = body.get("text", "")
        assert transcript.strip(), f"transcriber returned empty text: {body}"
        assert "ಮೆಹ್ತಾ" in transcript, f"expected 'ಮೆಹ್ತಾ' in transcript, got: {transcript!r}"
        assert body.get("engine") == "google_web", body


@pytest.mark.asyncio
async def test_tts_then_transcribe_gujarati_roundtrip():
    text = "મારે આજે ડોક્ટર મહેતાને મળવું છે"
    async with httpx.AsyncClient(timeout=60.0) as c:
        tts_resp = await c.post(api_url("/voice/tts"), json={"text": text, "language": "gu"})
        assert tts_resp.status_code == 200, tts_resp.text
        assert tts_resp.headers.get("x-tts-engine") == "edge_tts", tts_resp.headers
        audio = tts_resp.content
        assert len(audio) > 1200, f"suspiciously small audio: {len(audio)} bytes"

        files = {"file": ("speech.mp3", audio, "audio/mpeg")}
        tr_resp = await c.post(api_url("/voice/transcribe"), params={"language": "gu", "engine": "auto"}, files=files)
        assert tr_resp.status_code == 200, tr_resp.text
        body = tr_resp.json()
        transcript = body.get("text", "")
        assert transcript.strip(), f"transcriber returned empty text: {body}"
        assert "મહેતા" in transcript, f"expected 'મહેતા' in transcript, got: {transcript!r}"


@pytest.mark.asyncio
async def test_match_doctor_kannada_and_gujarati_unambiguous():
    async with httpx.AsyncClient(timeout=30.0) as c:
        r_kn = await c.post(api_url("/voice/match-doctor"), json={"transcript": "ಡಾಕ್ಟರ್ ಮೆಹ್ತಾ"})
        assert r_kn.status_code == 200, r_kn.text
        body_kn = r_kn.json()
        assert not body_kn["ambiguous"], body_kn
        assert body_kn["matches"], body_kn
        assert "Mehta" in body_kn["matches"][0]["name"], body_kn

        r_gu = await c.post(api_url("/voice/match-doctor"), json={"transcript": "ડોક્ટર મહેતા"})
        assert r_gu.status_code == 200, r_gu.text
        body_gu = r_gu.json()
        assert not body_gu["ambiguous"], body_gu
        assert body_gu["matches"], body_gu
        assert "Mehta" in body_gu["matches"][0]["name"], body_gu
