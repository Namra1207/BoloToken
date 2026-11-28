"""Pydantic v2 request/response models. Every model here needs a hand-written TS mirror in frontend/src/lib/types.ts."""

import uuid
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


def _uid() -> str:
    return str(uuid.uuid4())


# ---------- auth ----------
class LoginIn(BaseModel):
    username: str
    password: str = ""


class ChangePasswordIn(BaseModel):
    old_password: str
    new_password: str


class UserOut(BaseModel):
    id: str
    username: str
    name: str
    role: str
    doctor_id: Optional[str] = None
    must_change_password: bool = False


# ---------- doctors ----------
class DoctorPublic(BaseModel):
    id: str
    name: str
    specialization: str = "General Physician"
    languages: List[str] = Field(default_factory=lambda: ["en"])
    avg_consult_mins: int = 12
    start_time: str = "09:00"
    end_time: str = "13:00"
    weekdays: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5])
    about: str = ""
    active: bool = True
    waiting_today: int = 0
    paused: bool = False
    name_variants: List[str] = Field(default_factory=list)


class DoctorCreate(BaseModel):
    name: str
    username: str
    password: str
    specialization: str = "General Physician"
    languages: List[str] = Field(default_factory=lambda: ["en"])
    avg_consult_mins: int = 12
    start_time: str = "09:00"
    end_time: str = "13:00"
    weekdays: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5])
    about: str = ""
    name_variants: List[str] = Field(default_factory=list)


class DoctorUpdate(BaseModel):
    name: Optional[str] = None
    specialization: Optional[str] = None
    languages: Optional[List[str]] = None
    avg_consult_mins: Optional[int] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    weekdays: Optional[List[int]] = None
    about: Optional[str] = None
    active: Optional[bool] = None
    name_variants: Optional[List[str]] = None


class DoctorAdminOut(DoctorPublic):
    username: str = ""
    user_id: str = ""


class PasswordReset(BaseModel):
    new_password: str


# ---------- appointments / queue ----------
class BookingIn(BaseModel):
    doctor_id: str
    patient_name: str
    phone: str
    language: str = "en"
    source: str = "voice"  # voice | text | reception


class AppointmentOut(BaseModel):
    id: str
    token_label: str
    token_no: int
    doctor_id: str
    doctor_name: str
    patient_name: str
    phone_masked: str
    status: str
    appt_date: str
    booked_at: datetime
    language: str = "en"
    source: str = "voice"
    called_at: Optional[datetime] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    notes: str = ""
    duplicate: bool = False


class LiveStatus(BaseModel):
    token_label: str
    status: str
    position: Optional[int] = None
    ahead: int = 0
    est_wait_mins: Optional[int] = None
    now_serving: Optional[str] = None
    total_active: int = 0
    paused: bool = False
    current_patient_status: Optional[str] = None
    updated_at: datetime


class QueueRow(BaseModel):
    id: str
    token_label: str
    token_no: int
    patient_name: str
    phone_masked: str
    status: str
    position: Optional[int] = None
    booked_at: datetime
    wait_mins: int = 0
    source: str = "voice"
    language: str = "en"
    notes: str = ""


class QueueOut(BaseModel):
    doctor_id: str
    doctor_name: str
    date: str
    paused: bool = False
    now_serving: Optional[str] = None
    rows: List[QueueRow] = Field(default_factory=list)
    waiting: int = 0
    completed: int = 0


class SwapIn(BaseModel):
    a_id: str
    b_id: str


class CancelIn(BaseModel):
    reason: str = ""


class NotesIn(BaseModel):
    notes: str = ""


class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    wait_ok: Optional[bool] = None
    comment: str = ""


class TrackItem(BaseModel):
    appointment_id: str
    token_label: str
    doctor_name: str
    status: str
    position: Optional[int] = None
    est_wait_mins: Optional[int] = None


# ---------- clinic settings ----------
class ClinicSettings(BaseModel):
    id: str = "settings"
    name: str = "BoloToken Clinic"
    tagline: str = "The Queue That Speaks Your Language"
    address: str = ""
    phone: str = ""
    opening_hours: str = "Mon-Sat 9:00-13:00, 17:00-20:00"
    avg_consult_mins: int = 12
    supported_languages: List[str] = Field(default_factory=lambda: ["en", "hi", "gu"])
    whatsapp_enabled: bool = False  # real provider not configured — never faked
    booking_open: bool = True
    max_tokens_per_doctor: int = 0          # 0 = unlimited
    dashboard_refresh_secs: int = 8
    tv_ticker: str = "Please keep your token ready. Masks are recommended in the waiting area."
    tv_announce_english: bool = True        # repeat each call in English after the patient's language
    tv_repeat: int = 1
    logo_data: str = ""                     # admin-uploaded logo as a data: URL ("" = BoloToken mark)
    favicon_data: str = ""                  # browser-tab icon ("" = logo, then the default icon)
    show_footer: bool = True
    footer_text: str = "BoloToken Clinic · The Queue That Speaks Your Language"
    footer_links: List["FooterLink"] = Field(default_factory=list)
    footer_images: List["FooterImage"] = Field(default_factory=list)


class ClinicSettingsUpdate(BaseModel):
    name: Optional[str] = None
    tagline: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    opening_hours: Optional[str] = None
    avg_consult_mins: Optional[int] = None
    supported_languages: Optional[List[str]] = None
    booking_open: Optional[bool] = None
    max_tokens_per_doctor: Optional[int] = None
    dashboard_refresh_secs: Optional[int] = None
    tv_ticker: Optional[str] = None
    tv_announce_english: Optional[bool] = None
    tv_repeat: Optional[int] = None
    logo_data: Optional[str] = None
    show_footer: Optional[bool] = None
    favicon_data: Optional[str] = None
    footer_text: Optional[str] = None
    footer_links: Optional[List["FooterLink"]] = None
    footer_images: Optional[List["FooterImage"]] = None


# ---------- voice / AI ----------
class VoiceSessionIn(BaseModel):
    language: str = "en"
    engine: str = "web_speech"
    kind: str = "session"  # session | asr | tts | doctor_match
    intent: str = ""
    success: bool = True
    failure_reason: str = ""
    duration_ms: int = 0
    booking_completed: bool = False


class MatchIn(BaseModel):
    transcript: str


class FooterLink(BaseModel):
    label: str
    url: str


class FooterImage(BaseModel):
    data: str          # data:image/...;base64 URL uploaded by the admin
    alt: str = ""
    url: str = ""      # optional link when the image is clicked


class Branding(BaseModel):
    name: str
    tagline: str
    logo_data: str = ""
    favicon_data: str = ""
    show_footer: bool = True
    footer_text: str = ""
    footer_links: List[FooterLink] = Field(default_factory=list)
    footer_images: List[FooterImage] = Field(default_factory=list)


class TtsIn(BaseModel):
    text: str
    language: str = "en"
    tier: str = "auto"  # auto | premium | basic


class VoiceTestIn(BaseModel):
    language: str
    engine: str
    reference: str
    hypothesis: str = ""
    latency_ms: int = 0
    category: str = "short"        # short | long | doctor_name | numbers | code_mixed | token
    environment: str = "quiet"     # quiet | noisy
    speaker: str = ""              # e.g. "female, Surat accent"
    detected_ok: Optional[bool] = None
    naturalness: Optional[int] = Field(default=None, ge=1, le=5)


class VoiceTestOut(BaseModel):
    id: str
    ts: datetime
    language: str
    engine: str
    category: str
    environment: str
    speaker: str
    reference: str
    hypothesis: str
    latency_ms: int
    wer: float
    cer: float
    detected_ok: Optional[bool] = None
    naturalness: Optional[int] = None


# ---------- translation review ----------
class TranslationIn(BaseModel):
    language: str
    key: str
    value: str


class TranslationOverride(BaseModel):
    language: str
    key: str
    value: str
    updated_by: str = ""
    updated_at: Optional[datetime] = None


# ---------- waiting-room display ----------
class DisplayCall(BaseModel):
    doctor_id: str
    doctor_name: str
    token_label: str
    status: str
    language: str = "en"
    called_at: Optional[datetime] = None


class DisplayDoctor(BaseModel):
    doctor_id: str
    doctor_name: str
    specialization: str
    paused: bool = False
    now_serving: Optional[DisplayCall] = None
    up_next: List[str] = Field(default_factory=list)
    waiting: int = 0


class DisplayOut(BaseModel):
    clinic_name: str
    ticker: str
    announce_english: bool = True
    repeat: int = 1
    doctors: List[DisplayDoctor] = Field(default_factory=list)
    updated_at: datetime


# ---------- admin master controls ----------
class AppointmentAdminUpdate(BaseModel):
    patient_name: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None


class MasterResult(BaseModel):
    ok: bool = True
    action: str
    affected: int = 0


ClinicSettings.model_rebuild()
ClinicSettingsUpdate.model_rebuild()
