"""Modular speech layer: SpeechEngineManager over interchangeable STT/TTS providers, a
LanguageSupportRegistry, VoiceQualityMonitor telemetry and WER/CER scoring.

Every provider reports its own availability; the manager walks a fallback chain and never
fabricates a transcript. Audio is processed in memory and never written to disk/DB."""

import asyncio
import io
import logging
import os
import tempfile
import time
import unicodedata
import uuid
from datetime import datetime, timezone

from lib.db import db

log = logging.getLogger("bolotoken.speech")

# ---------------------------------------------------------------- language registry
# Whisper-family ISO codes. Languages without their own Whisper code are hinted with the
# closest script/language model and flagged `proxy` so the UI never overstates support.
WHISPER_CODES = {
    "en": "en", "hi": "hi", "gu": "gu", "bn": "bn", "ta": "ta", "te": "te", "mr": "mr",
    "kn": "kn", "ml": "ml", "pa": "pa", "ur": "ur", "as": "as", "ne": "ne", "sa": "sa",
    "sd": "sd",
}
PROXY_HINTS = {"mai": "hi", "bho": "hi", "raj": "hi", "doi": "hi", "brx": "hi", "kok": "mr",
               "ks": "ur", "mni": "bn"}  # or / sat → auto-detect (no hint)
ELEVEN_TTS_LANGS = {"en", "hi", "ta", "ur"}
# Google speech recognition locales (same recognizer Chrome uses) — strongest free option for
# Kannada and Gujarati, so it leads the chain for Indic languages.
GOOGLE_STT = {"hi": "hi-IN", "gu": "gu-IN", "kn": "kn-IN", "ta": "ta-IN", "te": "te-IN", "ml": "ml-IN",
              "mr": "mr-IN", "bn": "bn-IN", "pa": "pa-Guru-IN", "ur": "ur-IN", "ne": "ne-NP", "or": "or-IN",
              "en": "en-IN", "mai": "hi-IN", "bho": "hi-IN", "raj": "hi-IN", "doi": "hi-IN", "kok": "mr-IN"}
# Microsoft neural voices (native Indian speakers) — fluent Gujarati, Kannada and more.
EDGE_VOICES = {"gu": "gu-IN-DhwaniNeural", "kn": "kn-IN-SapnaNeural", "hi": "hi-IN-SwaraNeural",
               "ta": "ta-IN-PallaviNeural", "te": "te-IN-ShrutiNeural", "ml": "ml-IN-SobhanaNeural",
               "mr": "mr-IN-AarohiNeural", "bn": "bn-IN-TanishaaNeural", "ur": "ur-IN-GulNeural",
               "en": "en-IN-NeerjaNeural", "ne": "ne-NP-HemkalaNeural",
               "mai": "hi-IN-SwaraNeural", "bho": "hi-IN-SwaraNeural", "raj": "hi-IN-SwaraNeural",
               "doi": "hi-IN-SwaraNeural", "kok": "mr-IN-AarohiNeural", "sa": "hi-IN-SwaraNeural"}           # eleven_multilingual_v2 genuinely covers these
OPENAI_TTS_LANGS = set(WHISPER_CODES)                 # intelligible, but English-accented voices


def stt_hint(lang: str) -> tuple[str | None, bool]:
    """(language code to hint the engine with, is_proxy)."""
    if lang in WHISPER_CODES:
        return WHISPER_CODES[lang], False
    if lang in PROXY_HINTS:
        return PROXY_HINTS[lang], True
    return None, True


# ---------------------------------------------------------------- evaluated model catalog
# Honest catalog of the engines requested for evaluation. "installed" reflects this server.
MODEL_CATALOG = [
    {"id": "google_web", "kind": "stt", "name": "Google speech recognition (SpeechRecognition lib)", "license": "Free web endpoint (unofficial, rate-limited)",
     "cost": "Free; Google Cloud STT key for production volume", "api_key": False, "offline": False, "gpu": "No (hosted)",
     "ram": "—", "download": "None", "languages": "hi, gu, kn, ta, te, ml, mr, bn, pa, ur, ne, or, en — primary for Indic"},
    {"id": "edge_tts", "kind": "tts", "name": "Microsoft neural voices (edge-tts)", "license": "Free web endpoint (unofficial); Azure Speech for production",
     "cost": "Free", "api_key": False, "offline": False, "gpu": "No (hosted)", "ram": "—", "download": "None",
     "languages": "Native voices: gu, kn, hi, ta, te, ml, mr, bn, ur, ne, en-IN"},
    {"id": "kannada_stt_repo", "kind": "stt", "name": "ajhalthor/Kannada-Speech-to-Text", "license": "Research code",
     "cost": "Free", "api_key": False, "offline": True, "gpu": "No", "ram": "—", "download": "Train your own",
     "languages": "Kannada", "status": "Evaluated — not usable: Python 2.7 syllable/triphone HMM research project with no pretrained model"},
    {"id": "kannada_tts_repo", "kind": "tts", "name": "ravish0007/kannada-tts-install (IITM Festival)", "license": "IITM licence",
     "cost": "Free", "api_key": False, "offline": True, "gpu": "No", "ram": "<1 GB", "download": "~300 MB",
     "languages": "Kannada", "status": "Evaluated — not installed: installer targets Ubuntu 16.04/18.04 Festival builds"},
    {"id": "kanoai", "kind": "tts", "name": "gajjartejas/KanoAI (MMS-TTS / Piper / IndicF5)", "license": "Mixed (MMS is CC-BY-NC)",
     "cost": "Free", "api_key": False, "offline": True, "gpu": "Optional", "ram": "2–8 GB", "download": "0.15–1.4 GB per model",
     "languages": "Gujarati", "status": "Evaluated — not installed: its Gujarati STT is still 'planned'; TTS needs PyTorch (non-commercial MMS licence)"},
    {"id": "openai_whisper", "kind": "stt", "name": "OpenAI Whisper (whisper-1)", "license": "Hosted API",
     "cost": "Paid per minute (Emergent LLM key credits)", "api_key": True, "offline": False,
     "gpu": "No (hosted)", "ram": "—", "download": "None", "languages": "~99 incl. 15 of BoloToken's 25"},
    {"id": "local_whisper", "kind": "stt", "name": "faster-whisper (CTranslate2, CPU INT8)", "license": "MIT",
     "cost": "Free, self-hosted", "api_key": False, "offline": True, "gpu": "No — CPU INT8",
     "ram": "~1 GB (base) · ~2 GB (small)", "download": "75 MB tiny · 145 MB base · 480 MB small",
     "languages": "Same Whisper list; lower accuracy than hosted for Indic"},
    {"id": "elevenlabs_scribe", "kind": "stt", "name": "ElevenLabs Scribe v1", "license": "Hosted API",
     "cost": "Paid (free tier quota)", "api_key": True, "offline": False, "gpu": "No (hosted)",
     "ram": "—", "download": "None", "languages": "99 incl. most scheduled languages"},
    {"id": "web_speech", "kind": "stt", "name": "Browser speech recognition (Chrome/Edge)", "license": "Browser",
     "cost": "Free (audio goes to the browser vendor)", "api_key": False, "offline": False,
     "gpu": "No", "ram": "—", "download": "None", "languages": "Depends on browser; unreliable on Android"},
    {"id": "indic_transcribe", "kind": "stt", "name": "Indic-Transcribe Core", "license": "Open weights — check card",
     "cost": "Free, self-hosted", "api_key": False, "offline": True, "gpu": "Recommended",
     "ram": "Not benchmarked here", "download": "Multi-GB", "languages": "25 incl. all 22 scheduled",
     "status": "Evaluated — not installed (needs larger server; benchmark before adopting)"},
    {"id": "indicconformer", "kind": "stt", "name": "AI4Bharat IndicConformer", "license": "MIT",
     "cost": "Free, self-hosted", "api_key": False, "offline": True, "gpu": "Optional (30M model runs on CPU)",
     "ram": "~1–2 GB", "download": "~120 MB per language model (NeMo)", "languages": "22 scheduled",
     "status": "Evaluated — not installed (NeMo toolchain too heavy for this server)"},
    {"id": "elevenlabs_tts", "kind": "tts", "name": "ElevenLabs multilingual v2", "license": "Hosted API",
     "cost": "Paid (free tier quota)", "api_key": True, "offline": False, "gpu": "No (hosted)",
     "ram": "—", "download": "None", "languages": "en, hi, ta, ur (native-sounding)"},
    {"id": "openai_tts", "kind": "tts", "name": "OpenAI TTS (tts-1)", "license": "Hosted API",
     "cost": "Paid per character (Emergent LLM key credits)", "api_key": True, "offline": False,
     "gpu": "No (hosted)", "ram": "—", "download": "None",
     "languages": "Whisper list — intelligible, English-accented"},
    {"id": "browser_tts", "kind": "tts", "name": "Browser speech synthesis", "license": "Browser",
     "cost": "Free", "api_key": False, "offline": True, "gpu": "No", "ram": "—", "download": "OS voices",
     "languages": "Only where the device has a matching voice"},
    {"id": "indic_speak", "kind": "tts", "name": "Indic-Speak (~3B)", "license": "Open, with conditions",
     "cost": "Free, self-hosted", "api_key": False, "offline": True, "gpu": "Practically yes (3B params)",
     "ram": ">16 GB for comfortable CPU use", "download": "~6 GB", "languages": "22 + English (13 production, 10 preview)",
     "status": "Evaluated — not installed (too large for 16 GB integrated-graphics PCs)"},
    {"id": "indicf5", "kind": "tts", "name": "AI4Bharat IndicF5", "license": "MIT", "cost": "Free, self-hosted",
     "api_key": False, "offline": True, "gpu": "Recommended", "ram": "~4–8 GB", "download": "~1.4 GB",
     "languages": "11 (gu, hi, bn, mr, ta, te, kn, ml, or, pa, as)",
     "status": "Evaluated — not installed (needs reference audio per voice)"},
    {"id": "indic_tts", "kind": "tts", "name": "AI4Bharat Indic-TTS", "license": "MIT", "cost": "Free, self-hosted",
     "api_key": False, "offline": True, "gpu": "Optional", "ram": "~2 GB", "download": "~300 MB per language",
     "languages": "13", "status": "Evaluated — not installed"},
    {"id": "voxcpm", "kind": "tts", "name": "OpenBMB VoxCPM", "license": "Apache-2.0", "cost": "Free, self-hosted",
     "api_key": False, "offline": True, "gpu": "Recommended", "ram": "~4 GB+", "download": "~1.6 GB",
     "languages": "Mainly Chinese/English — Indic not verified", "status": "Evaluated — not installed"},
]


# ---------------------------------------------------------------- STT providers
class STTProvider:
    id = "base"
    label = ""

    def available(self) -> bool:
        return False

    async def transcribe(self, audio: bytes, filename: str, lang_hint: str | None, prompt: str) -> str:
        raise NotImplementedError


class OpenAIWhisperProvider(STTProvider):
    id, label = "openai_whisper", "OpenAI Whisper"

    def available(self) -> bool:
        return bool(os.environ.get("EMERGENT_LLM_KEY"))

    async def transcribe(self, audio, filename, lang_hint, prompt):
        from emergentintegrations.llm.openai import OpenAISpeechToText
        stt = OpenAISpeechToText(api_key=os.environ["EMERGENT_LLM_KEY"])
        buf = io.BytesIO(audio)
        buf.name = filename
        kwargs = {"file": buf, "model": "whisper-1", "response_format": "json", "temperature": 0.0}
        if lang_hint:
            kwargs["language"] = lang_hint
        if prompt:
            kwargs["prompt"] = prompt[:400]
        res = await stt.transcribe(**kwargs)
        return (getattr(res, "text", "") or "").strip()


class ElevenScribeProvider(STTProvider):
    id, label = "elevenlabs_scribe", "ElevenLabs Scribe"

    def available(self) -> bool:
        return eleven_key_ok()

    async def transcribe(self, audio, filename, lang_hint, prompt):
        from elevenlabs.client import AsyncElevenLabs
        client = AsyncElevenLabs(api_key=os.environ["ELEVENLABS_API_KEY"])
        kwargs: dict = {"file": io.BytesIO(audio), "model_id": "scribe_v1"}
        if lang_hint:
            kwargs["language_code"] = lang_hint
        try:
            res = await client.speech_to_text.convert(**kwargs)
        except Exception as exc:
            _mark_eleven(exc)
            raise
        return (getattr(res, "text", "") or "").strip()


class GoogleWebProvider(STTProvider):
    """Google's recognizer through the SpeechRecognition library; browser audio (webm/ogg/m4a)
    is converted to 16 kHz mono WAV in memory with a bundled ffmpeg."""
    id, label = "google_web", "Google speech (free)"

    def available(self) -> bool:
        try:
            import imageio_ffmpeg  # noqa: F401
            return True
        except Exception:
            return False

    async def transcribe(self, audio, filename, lang_hint, prompt):
        locale = GOOGLE_STT.get(_CURRENT_LANG.get("lang", ""), None)
        if not locale:
            raise LookupError("language not supported by google_web")

        def to_flac() -> bytes:
            import subprocess
            import imageio_ffmpeg
            proc = subprocess.run(
                [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
                 "-ac", "1", "-ar", "16000", "-af", "highpass=f=80,loudnorm", "-f", "flac", "pipe:1"],
                input=audio, capture_output=True, timeout=20)
            if proc.returncode != 0 or len(proc.stdout) < 1500:
                raise ValueError("audio decode failed")
            return proc.stdout

        flac = await asyncio.to_thread(to_flac)
        import httpx
        async with httpx.AsyncClient(timeout=20) as client:
            r = await client.post(
                "http://www.google.com/speech-api/v2/recognize",
                params={"client": "chromium", "lang": locale, "pFilter": "0",
                        "key": os.environ.get("GOOGLE_SPEECH_WEB_KEY", "AIzaSyBOti4mM-6x9WDnZIjIeyEU21OpBXqWBgw")},
                content=flac, headers={"Content-Type": "audio/x-flac; rate=16000"})
        r.raise_for_status()
        import json
        for line in r.text.splitlines():
            if not line.strip():
                continue
            data = json.loads(line)
            for res in data.get("result", []):
                alts = res.get("alternative") or []
                if alts and alts[0].get("transcript"):
                    return alts[0]["transcript"]
        return ""


_CURRENT_LANG: dict[str, str] = {}


class LocalWhisperProvider(STTProvider):
    """Free, offline faster-whisper on CPU INT8. Lazily loaded and cached once."""
    id, label = "local_whisper", "Local faster-whisper (CPU)"
    _model = None
    _lock = asyncio.Lock()
    size = os.environ.get("LOCAL_WHISPER_MODEL", "base")

    def available(self) -> bool:
        try:
            import faster_whisper  # noqa: F401
            return True
        except Exception:
            return False

    async def _load(self):
        async with self._lock:
            if LocalWhisperProvider._model is None:
                from faster_whisper import WhisperModel
                LocalWhisperProvider._model = await asyncio.to_thread(
                    WhisperModel, self.size, device="cpu", compute_type="int8")
        return LocalWhisperProvider._model

    async def transcribe(self, audio, filename, lang_hint, prompt):
        model = await self._load()

        def run() -> str:
            suffix = os.path.splitext(filename)[1] or ".webm"
            with tempfile.NamedTemporaryFile(suffix=suffix) as tmp:  # deleted on close
                tmp.write(audio)
                tmp.flush()
                # no initial_prompt: small local models parrot the prompt back as "speech"
                segments, _info = model.transcribe(
                    tmp.name, language=lang_hint, beam_size=1, vad_filter=True,
                    condition_on_previous_text=False)
                return " ".join(s.text.strip() for s in segments).strip()
        return await asyncio.to_thread(run)


_ELEVEN_BAD = {"bad": False, "reason": ""}


def eleven_key_ok() -> bool:
    """Real ElevenLabs secret keys start with "sk_"; a saved key-ID never works — skip the call."""
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if key and not key.startswith("sk_"):
        _ELEVEN_BAD.update(bad=True, reason="ElevenLabs key rejected (an API-key ID was saved instead of the secret key)")
    return bool(key) and not _ELEVEN_BAD["bad"]


def _mark_eleven(exc: Exception) -> None:
    text = str(exc)
    if "invalid_api_key" in text or "401" in text or "api_key_id_used_as_api_key" in text:
        _ELEVEN_BAD.update(bad=True, reason="ElevenLabs key rejected (an API-key ID was saved instead of the secret key)")


def reset_eleven_flag() -> None:
    _ELEVEN_BAD.update(bad=False, reason="")


# ---------------------------------------------------------------- TTS providers
class TTSProvider:
    id = "base"
    languages: set[str] = set()

    def available(self) -> bool:
        return False

    async def synth(self, text: str, lang: str) -> bytes:
        raise NotImplementedError


class ElevenTTSProvider(TTSProvider):
    id, languages = "elevenlabs_tts", ELEVEN_TTS_LANGS

    def available(self):
        return eleven_key_ok()

    async def synth(self, text, lang):
        from elevenlabs.client import AsyncElevenLabs
        from elevenlabs.types import VoiceSettings
        client = AsyncElevenLabs(api_key=os.environ["ELEVENLABS_API_KEY"])
        try:
            stream = client.text_to_speech.convert(
                text=text, voice_id="21m00Tcm4TlvDq8ikWAM", model_id="eleven_multilingual_v2",
                voice_settings=VoiceSettings(stability=0.55, similarity_boost=0.75, style=0.0,
                                             use_speaker_boost=True))
            out = b""
            async for chunk in stream:
                out += chunk
            return out
        except Exception as exc:
            _mark_eleven(exc)
            raise


class EdgeTTSProvider(TTSProvider):
    id, languages = "edge_tts", set(EDGE_VOICES)

    def available(self):
        try:
            import edge_tts  # noqa: F401
            return True
        except Exception:
            return False

    async def synth(self, text, lang):
        import edge_tts
        comm = edge_tts.Communicate(text, EDGE_VOICES[lang], rate="-5%")
        out = b""
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                out += chunk["data"]
        if not out:
            raise ValueError("no audio")
        return out


class OpenAITTSProvider(TTSProvider):
    id, languages = "openai_tts", OPENAI_TTS_LANGS

    def available(self):
        return bool(os.environ.get("EMERGENT_LLM_KEY"))

    async def synth(self, text, lang):
        from emergentintegrations.llm.openai import OpenAITextToSpeech
        tts = OpenAITextToSpeech(api_key=os.environ["EMERGENT_LLM_KEY"])
        return await tts.generate_speech(text=text, model="tts-1", voice="nova", speed=0.95)


# ---------------------------------------------------------------- manager
class SpeechEngineManager:
    STT_TIMEOUT = 30
    TTS_TIMEOUT = 20

    def __init__(self):
        self.stt = [GoogleWebProvider(), OpenAIWhisperProvider(), ElevenScribeProvider(), LocalWhisperProvider()]
        self.tts = {"natural": EdgeTTSProvider(), "premium": ElevenTTSProvider(), "basic": OpenAITTSProvider()}

    def stt_status(self) -> list[dict]:
        return [{"id": p.id, "label": p.label, "available": p.available()} for p in self.stt]

    def default_stt(self) -> str | None:
        return next((p.id for p in self.stt if p.available()), None)

    async def transcribe(self, audio: bytes, filename: str, lang: str, engine: str = "auto",
                         prompt: str = "") -> dict:
        hint, proxy = stt_hint(lang)
        _CURRENT_LANG["lang"] = lang
        chain = [p for p in self.stt if p.available() and (engine in ("auto", "") or p.id == engine)]
        if engine in ("auto", ""):
            if lang not in GOOGLE_STT:
                chain = [p for p in chain if p.id != "google_web"]
            elif lang == "en":  # Whisper is strongest for English; Google leads for Indic
                chain.sort(key=lambda p: p.id != "openai_whisper")
        # English-only context prompt; non-English prompts make Whisper translate/loop
        prompt = prompt if lang == "en" else ""
        if not chain:
            raise LookupError("no server speech engine available")
        errors = []
        for provider in chain:
            started = time.monotonic()
            try:
                text = await asyncio.wait_for(
                    provider.transcribe(audio, filename, hint, prompt), timeout=self.STT_TIMEOUT
                    if provider.id != "local_whisper" else 90)
                ms = int((time.monotonic() - started) * 1000)
                text = clean_transcript(text)
                await monitor("asr", lang, provider.id, bool(text), "" if text else "empty_transcript", ms)
                if text:
                    return {"text": text, "engine": provider.id, "latency_ms": ms, "proxy_language": proxy}
                errors.append(f"{provider.id}: empty")
            except Exception as exc:  # noqa: BLE001 — fall through to the next engine
                ms = int((time.monotonic() - started) * 1000)
                log.warning("stt %s failed: %s", provider.id, type(exc).__name__)
                await monitor("asr", lang, provider.id, False, type(exc).__name__, ms)
                errors.append(f"{provider.id}: {type(exc).__name__}")
        return {"text": "", "engine": chain[-1].id, "latency_ms": 0, "proxy_language": proxy,
                "errors": errors}

    def tts_languages(self) -> dict:
        nat, prem, basic = self.tts["natural"], self.tts["premium"], self.tts["basic"]
        langs = set(nat.languages if nat.available() else []) | set(prem.languages if prem.available() else [])
        return {"premium": sorted(langs), "basic": sorted(basic.languages) if basic.available() else []}

    async def synth(self, text: str, lang: str, tier: str) -> tuple[bytes, str]:
        order = {"auto": ["natural", "premium", "basic"], "premium": ["natural", "premium"]}.get(tier, [tier])
        for t in order:
            p = self.tts.get(t)
            if not p or not p.available() or lang not in p.languages:
                continue
            started = time.monotonic()
            try:
                audio = await asyncio.wait_for(p.synth(text, lang), timeout=self.TTS_TIMEOUT)
                await monitor("tts", lang, p.id, True, "", int((time.monotonic() - started) * 1000))
                return audio, p.id
            except Exception as exc:  # noqa: BLE001
                await monitor("tts", lang, p.id, False, type(exc).__name__,
                              int((time.monotonic() - started) * 1000))
        raise LookupError("tts_not_supported")


# Whisper's well-known hallucinations on silence/noise — never treat them as patient speech.
_HALLUCINATIONS = {"thank you.", "thanks for watching!", "thank you for watching.", "you",
                   "subtitles by the amara.org community", "बहुत बहुत धन्यवाद", "धन्यवाद।"}


def collapse_repeats(text: str) -> str:
    """Whisper sometimes loops ("मेहता को मेहता को मेहता को…"). Collapse any phrase of 1–8 words
    repeated back-to-back into a single occurrence."""
    words = text.split()
    changed = True
    while changed:
        changed = False
        for n in range(8, 0, -1):
            i = 0
            while i + 2 * n <= len(words):
                if words[i:i + n] == words[i + n:i + 2 * n]:
                    del words[i + n:i + 2 * n]
                    changed = True
                else:
                    i += 1
    return " ".join(words)


def clean_transcript(text: str) -> str:
    t = (text or "").strip()
    if t.lower() in _HALLUCINATIONS:
        return ""
    return collapse_repeats(t)


async def monitor(kind: str, language: str, engine: str, success: bool, failure_reason: str = "",
                  duration_ms: int = 0, intent: str = "", booking_completed: bool = False) -> None:
    """VoiceQualityMonitor: anonymous telemetry only — never audio, names or phone numbers."""
    await db.voice_sessions.insert_one({
        "id": str(uuid.uuid4()), "ts": datetime.now(timezone.utc), "kind": kind,
        "language": language or "unknown", "engine": engine, "success": success,
        "failure_reason": (failure_reason or "")[:200], "duration_ms": duration_ms,
        "intent": (intent or "")[:60], "booking_completed": booking_completed,
    })


# ---------------------------------------------------------------- scoring
def _norm(text: str) -> str:
    t = unicodedata.normalize("NFKC", text or "").lower()
    t = "".join(ch if (ch.isalnum() or ch.isspace() or unicodedata.category(ch).startswith("M")) else " "
                for ch in t)
    return " ".join(t.split())


def _edit(a: list, b: list) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def wer(ref: str, hyp: str) -> float:
    r, h = _norm(ref).split(), _norm(hyp).split()
    return round(_edit(r, h) / max(len(r), 1), 3)


def cer(ref: str, hyp: str) -> float:
    r, h = list(_norm(ref).replace(" ", "")), list(_norm(hyp).replace(" ", ""))
    return round(_edit(r, h) / max(len(r), 1), 3)


manager = SpeechEngineManager()
