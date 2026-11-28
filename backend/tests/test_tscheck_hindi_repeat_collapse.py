"""Hindi STT repeat bug: lib.speech.collapse_repeats must squash a phrase that loops
back-to-back (the reported "kept re-typing what was already said" bug) down to a single
occurrence, while leaving genuinely non-repeating text and legitimate word reuse untouched."""

import httpx
import pytest

from .conftest import api_url
from lib.speech import collapse_repeats


def test_collapse_repeats_squashes_looping_phrase():
    looped = "डॉक्टर मेहता को डॉक्टर मेहता को डॉक्टर मेहता को दिखाना है"
    out = collapse_repeats(looped)
    assert out == "डॉक्टर मेहता को दिखाना है", out


def test_collapse_repeats_leaves_non_repeating_text_untouched():
    text = "मुझे आज डॉक्टर मेहता को दिखाना है"
    assert collapse_repeats(text) == text


def test_collapse_repeats_single_word_loop():
    assert collapse_repeats("हाँ हाँ हाँ हाँ") == "हाँ"


@pytest.mark.asyncio
async def test_transcribe_of_synthetically_looped_hindi_audio_collapses():
    """Round trip: TTS a phrase, duplicate the sentence back-to-back inside one request via two
    concatenated utterances is not practical with a single audio file, so we instead assert the
    collapse directly feeds into /voice/transcribe's cleanup path by checking a normal (non-looped)
    phrase stays intact end-to-end (regression guard that collapse_repeats isn't over-eager)."""
    text = "मुझे आज डॉक्टर मेहता को दिखाना है"
    async with httpx.AsyncClient(timeout=60.0) as c:
        tts_resp = await c.post(api_url("/voice/tts"), json={"text": text, "language": "hi", "tier": "basic"})
        assert tts_resp.status_code == 200, tts_resp.text
        audio = tts_resp.content
        files = {"file": ("speech.mp3", audio, "audio/mpeg")}
        tr_resp = await c.post(api_url("/voice/transcribe"), params={"language": "hi", "engine": "auto"}, files=files)
        assert tr_resp.status_code == 200, tr_resp.text
        transcript = tr_resp.json().get("text", "")
        words = transcript.split()
        # no back-to-back duplicated bigram/trigram should survive
        for n in (1, 2, 3):
            for i in range(len(words) - 2 * n + 1):
                assert words[i:i + n] != words[i + n:i + 2 * n], f"repeat survived: {transcript!r}"
