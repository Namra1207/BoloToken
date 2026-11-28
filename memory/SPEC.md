# BoloToken — living spec

Multilingual, voice-first clinic queue platform. Patients (no login) book a token by voice or text in 25 languages and track it live; doctors manage their queue; admin controls everything.

## Routes
- `/` landing (Patient / Doctor-Staff cards) · `/book` language picker → assistant conversation → review → explicit confirm → `/token/:id`
- `/token/:id` token card, QR, print/PDF(print dialog)/share/.ics/Google calendar, live position (poll 4s), browser notifications, cancel, feedback
- `/track` lookup by phone · `/staff` shared login → admin → `/admin`, doctor → `/doctor`

## Auth
- httpOnly JWT cookie `bt_session`. Admin username `admin` (password in memory/test_credentials.md; no empty password). Old `123456` admin auto-migrates on startup. Doctors: username/password created by admin. Patients never log in.
- Server-side RBAC: `/api/admin/*` admin only (401 anon, 403 doctor). `/api/queue/{doctor_id}` admin any, doctor only own (404 otherwise).

## Data (MongoDB)
users, doctors (name_variants for multilingual matching), patients (by phone), appointments (token_no unique per doctor/day via atomic `counters`, `order` for queue position, statuses waiting/called/in_consultation/completed/skipped/cancelled/no_show), queue_states (pause), clinic_settings, voice_sessions (real telemetry), audit_logs, feedback.

## Key flows
- Booking idempotent: same phone+doctor+day active → returns existing token (`duplicate: true`).
- Swap exchanges `order` of two waiting patients (guarded, conflict → 409).
- Voice (backend `lib/speech.py` SpeechEngineManager): STT chain OpenAI Whisper (Emergent LLM key, default) → ElevenLabs Scribe (only if key starts with sk_) → local faster-whisper base CPU INT8 (free/offline, slow ~20s, weak for Indic). `/api/voice/transcribe?language=&engine=auto|openai_whisper|local_whisper`. Frontend `voice/asr.ts`: one mic stream → AudioProcessor (waveform + VAD auto-stop after 1.6s silence, no-speech timeout 9s), live preview every 2.5s, transcript editable before auto-send; engine picker (Best/Cloud/Local/Browser). Browser engine fixed: waits for final results, keeps interim words, no second mic on Android.
- TTS: ElevenLabs natural (en/hi/ta/ur, needs valid key) → matching browser voice → OpenAI tts-1 (accented) → silent. Language caps registry `voiceCaps()` in languages.ts (stt verified/limited/proxy/none; tts natural/accented/device).
- Family booking: after a token, assistant offers another family member on the same phone (skips phone step). Duplicate rule = phone+name+doctor+day. Patients unique per (phone,name).
- `/tv` public waiting-room display (tokens only, no names), polls 3s, announces new calls in patient language (+English per settings) after "Enable announcements".
- Admin tabs: Master controls (one-click pause/resume all, open/close booking, complete in-consultation, no-show called, cancel today, (de)activate all doctors; destructive need confirm=true; edit any appointment name/status), Doctors (edit profile, deactivate, permanent delete with confirm), Voice lab (record→WER/CER, TTS naturalness ratings, engine catalog incl. evaluated-not-installed Indic models), Translations (override any phrase per language; `/api/i18n/overrides` merged at runtime), Settings (booking_open, max_tokens_per_doctor, dashboard_refresh_secs, tv_ticker, tv_announce_english, tv_repeat).
- Doctor matching `/api/voice/match-doctor`: normalized fuzzy + variants; ambiguous → asks "Did you mean A or B?"; never invents.
- Language support tiers in `frontend/src/i18n/languages.ts`: tested (en, hi, gu), partial, text.

## Seed (`python seed.py`, idempotent)
4 doctors: Dr. Arjun Mehta, Dr. Kavita Shah (each with 3 live patients today), Dr. Rajesh Mehra, Dr. Priya Patel; 7 days of completed history; demo patients 9000000001-8 ("Demo …").

## Real-time
Polling every 4s (not WebSockets) — deliberate deviation.

## Update (iteration 3)
- STT chain for Indic languages: Google speech recognition (ffmpeg→FLAC, free web endpoint) → OpenAI Whisper → local faster-whisper. English: Whisper first. Repeated phrases are collapsed server-side. Whisper prompt is English-only. Kannada, Gujarati, Hindi and English were verified with a TTS→STT round trip.
- TTS chain: Microsoft neural voices via edge-tts (gu-IN-Dhwani, kn-IN-Sapna, hi-IN-Swara, …) → ElevenLabs → OpenAI tts-1 → browser voice.
- Doctor matching maps every Brahmic script onto Devanagari (so ಮೆಹ್ತಾ and મહેતા both match मेहता) and keeps matras.
- Global top-left Back button (navigate(-1), falls back to /) on every page except the landing page.
- Admin can upload a clinic logo (Settings, stored as a data URL, under 500 KB). Public `/api/display/branding` serves it to the Logo component.
- User-suggested repos evaluated: Kannada-Speech-to-Text (Py2.7 HMM, no model), kannada-tts-install (Ubuntu 16/18 Festival) and KanoAI (STT only planned) are not installable here. They are listed in the Voice lab catalog.
- Security: staff accounts that still use a seeded or admin-set password are forced to set their own at first sign-in (`must_change_password`, enforced in `require_staff`). Public /voice/transcribe is limited to 40 calls/min per IP and /voice/tts to 60 calls/min per IP.
- Footer images: admin uploads up to 6 images (≤300 KB each, optional link) in Settings → Website footer; served in /api/display/branding footer_images and shown in SiteFooter.
- Browser tab icon: default is the user's Healthcare Communication logo (public asset URL in index.html). Admin can change it in Settings (favicon_data, falls back to logo_data, then the default). FaviconSync applies it live.
