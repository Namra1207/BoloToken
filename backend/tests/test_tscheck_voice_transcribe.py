"""Voice transcriber: POST /api/voice/tts -> real Hindi speech -> POST /api/voice/transcribe
must round-trip to non-empty Hindi text containing the doctor's name; tiny/silent audio -> 422."""

import httpx
import pytest

from .conftest import api_url


@pytest.mark.asyncio
async def test_tts_then_transcribe_hindi_roundtrip():
    text = "मुझे आज डॉक्टर मेहता को दिखाना है"
    async with httpx.AsyncClient(timeout=60.0) as c:
        tts_resp = await c.post(api_url("/voice/tts"), json={"text": text, "language": "hi", "tier": "basic"})
        assert tts_resp.status_code == 200, tts_resp.text
        audio = tts_resp.content
        assert len(audio) > 1200, f"tts produced suspiciously small audio: {len(audio)} bytes"

        files = {"file": ("speech.mp3", audio, "audio/mpeg")}
        tr_resp = await c.post(api_url("/voice/transcribe"), params={"language": "hi", "engine": "auto"}, files=files)
        assert tr_resp.status_code == 200, tr_resp.text
        body = tr_resp.json()
        transcript = body.get("text", "")
        assert transcript.strip(), f"transcriber returned empty text: {body}"
        assert "मेहता" in transcript, f"expected doctor name 'मेहता' in transcript, got: {transcript!r}"
        assert body.get("engine") in ("google_web", "openai_whisper"), body


@pytest.mark.asyncio
async def test_transcribe_rejects_tiny_silent_audio():
    async with httpx.AsyncClient(timeout=30.0) as c:
        tiny_audio = b"\x00" * 500  # well under the 1200-byte MIN_AUDIO_BYTES floor
        files = {"file": ("silence.webm", tiny_audio, "audio/webm")}
        r = await c.post(api_url("/voice/transcribe"), params={"language": "en"}, files=files)
        assert r.status_code == 422, r.text
        assert "text" not in r.json() or not r.json().get("text")
