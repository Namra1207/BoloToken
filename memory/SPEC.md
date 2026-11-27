# BoloToken — living spec

Multilingual, voice-first clinic queue platform. Patients (no login) book a token by voice or text in 25 languages and track it live; doctors manage their queue; admin controls everything.

## Routes
- `/` landing (Patient / Doctor-Staff cards) · `/book` language picker → assistant conversation → review → explicit confirm → `/token/:id`
- `/token/:id` token card, QR, print/PDF(print dialog)/share/.ics/Google calendar, live position (poll 4s), browser notifications, cancel, feedback
- `/track` lookup by phone · `/staff` shared login → admin → `/admin`, doctor → `/doctor`

## Auth
- httpOnly JWT cookie `bt_session`. Admin ID `123456` with password `123456` OR empty. Doctors: username/password created by admin. Patients never log in.
- Server-side RBAC: `/api/admin/*` admin only (401 anon, 403 doctor). `/api/queue/{doctor_id}` admin any, doctor only own (404 otherwise).

## Data (MongoDB)
users, doctors (name_variants for multilingual matching), patients (by phone), appointments (token_no unique per doctor/day via atomic `counters`, `order` for queue position, statuses waiting/called/in_consultation/completed/skipped/cancelled/no_show), queue_states (pause), clinic_settings, voice_sessions (real telemetry), audit_logs, feedback.

## Key flows
- Booking idempotent: same phone+doctor+day active → returns existing token (`duplicate: true`).
- Swap exchanges `order` of two waiting patients (guarded, conflict → 409).
- Voice: engine 1 browser Web Speech, engine 2 ElevenLabs Scribe (`/api/voice/transcribe`), typing always. TTS: ElevenLabs for en/hi/ta/ur, else matching browser voice, else silent (text on screen).
- Doctor matching `/api/voice/match-doctor`: normalized fuzzy + variants; ambiguous → asks "Did you mean A or B?"; never invents.
- Language support tiers in `frontend/src/i18n/languages.ts`: tested (en, hi, gu), partial, text.

## Seed (`python seed.py`, idempotent)
4 doctors: Dr. Arjun Mehta, Dr. Kavita Shah (each with 3 live patients today), Dr. Rajesh Mehra, Dr. Priya Patel; 7 days of completed history; demo patients 9000000001-8 ("Demo …").

## Real-time
Polling every 4s (not WebSockets) — deliberate deviation.
