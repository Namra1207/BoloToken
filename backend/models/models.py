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


class ClinicSettingsUpdate(BaseModel):
    name: Optional[str] = None
    tagline: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    opening_hours: Optional[str] = None
    avg_consult_mins: Optional[int] = None
    supported_languages: Optional[List[str]] = None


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
