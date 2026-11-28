// Hand-written mirrors of the backend Pydantic models (backend/models/models.py).
// Keep every change here in the same edit as its Pydantic counterpart.

export type Role = "admin" | "doctor";

export type ApptStatus =
  | "waiting"
  | "called"
  | "in_consultation"
  | "completed"
  | "skipped"
  | "cancelled"
  | "no_show";

export interface StaffUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  doctor_id: string | null;
  must_change_password: boolean;
}

export interface DoctorPublic {
  id: string;
  name: string;
  specialization: string;
  languages: string[];
  avg_consult_mins: number;
  start_time: string;
  end_time: string;
  weekdays: number[];
  about: string;
  active: boolean;
  waiting_today: number;
  paused: boolean;
  name_variants: string[];
}

export interface DoctorAdminOut extends DoctorPublic {
  username: string;
  user_id: string;
}

export interface DoctorCreate {
  name: string;
  username: string;
  password: string;
  specialization: string;
  languages: string[];
  avg_consult_mins: number;
  start_time: string;
  end_time: string;
  weekdays: number[];
  about: string;
  name_variants: string[];
}

export interface BookingPayload {
  doctor_id: string;
  patient_name: string;
  phone: string;
  language: string;
  source: "voice" | "text" | "reception";
}

export interface Appointment {
  id: string;
  token_label: string;
  token_no: number;
  doctor_id: string;
  doctor_name: string;
  patient_name: string;
  phone_masked: string;
  status: ApptStatus;
  appt_date: string;
  booked_at: string;
  language: string;
  source: string;
  called_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  notes: string;
  duplicate: boolean;
}

export interface LiveStatus {
  token_label: string;
  status: ApptStatus;
  position: number | null;
  ahead: number;
  est_wait_mins: number | null;
  now_serving: string | null;
  total_active: number;
  paused: boolean;
  current_patient_status: string | null;
  updated_at: string;
}

export interface QueueRow {
  id: string;
  token_label: string;
  token_no: number;
  patient_name: string;
  phone_masked: string;
  status: ApptStatus;
  position: number | null;
  booked_at: string;
  wait_mins: number;
  source: string;
  language: string;
  notes: string;
}

export interface QueueOut {
  doctor_id: string;
  doctor_name: string;
  date: string;
  paused: boolean;
  now_serving: string | null;
  rows: QueueRow[];
  waiting: number;
  completed: number;
}

export interface TrackItem {
  appointment_id: string;
  token_label: string;
  doctor_name: string;
  status: ApptStatus;
  position: number | null;
  est_wait_mins: number | null;
}

export interface ClinicSettings {
  id: string;
  name: string;
  tagline: string;
  address: string;
  phone: string;
  opening_hours: string;
  avg_consult_mins: number;
  supported_languages: string[];
  whatsapp_enabled: boolean;
  booking_open: boolean;
  max_tokens_per_doctor: number;
  dashboard_refresh_secs: number;
  tv_ticker: string;
  tv_announce_english: boolean;
  tv_repeat: number;
  logo_data: string;
  favicon_data: string;
  show_footer: boolean;
  footer_text: string;
  footer_links: FooterLink[];
  footer_images: FooterImage[];
}

export interface FooterImage {
  data: string;
  alt: string;
  url: string;
}

export interface FooterLink {
  label: string;
  url: string;
}

export interface Branding {
  name: string;
  tagline: string;
  logo_data: string;
  favicon_data: string;
  show_footer: boolean;
  footer_text: string;
  footer_links: FooterLink[];
  footer_images: FooterImage[];
}

export interface HourlyPoint {
  hour: number;
  count: number;
}

export interface TrendPoint {
  date: string;
  count: number;
  completed: number;
}

export interface PerDoctorPoint {
  doctor_id: string;
  name: string;
  active: boolean;
  total: number;
  waiting: number;
  completed: number;
}

export interface AdminStats {
  today: {
    total: number;
    waiting: number;
    called: number;
    in_consultation: number;
    completed: number;
    cancelled: number;
    no_show: number;
    skipped: number;
    waiting_now: number;
    avg_wait_mins: number;
    avg_consult_mins: number;
  };
  doctors_active: number;
  per_doctor: PerDoctorPoint[];
  hourly: HourlyPoint[];
  trend: TrendPoint[];
}

export interface DoctorAnalytics {
  avg_wait_mins: number;
  avg_consult_mins: number;
  no_show_rate: number;
  today_total: number;
  hourly: HourlyPoint[];
  trend: TrendPoint[];
}

export interface LangCount {
  language: string;
  count: number;
}

export interface FailureCount {
  reason: string;
  count: number;
}

export interface VoiceRecent {
  ts: string | null;
  language: string;
  engine: string;
  kind: string;
  success: boolean;
  failure_reason: string;
}

export interface VoiceAnalytics {
  total_sessions: number;
  success_rate: number;
  asr_success_rate: number;
  booking_completion_rate: number;
  avg_duration_ms: number;
  by_language: LangCount[];
  failures: FailureCount[];
  recent: VoiceRecent[];
}

export interface AuditEntry {
  ts: string | null;
  actor: string;
  role: string;
  action: string;
  target: string;
  details: string;
}

export interface VoiceEngineStatus {
  server_asr: boolean;
  server_tts: boolean;
  server_tts_languages: string[];
  browser_asr: string;
  privacy: string;
}

export interface DoctorMatch {
  id: string;
  name: string;
  specialization: string;
  score: number;
}

export interface DoctorMatchResult {
  matches: DoctorMatch[];
  ambiguous: boolean;
  normalized: string;
}

// ---------- voice lab (mirrors VoiceTestIn / VoiceTestOut) ----------
export interface VoiceTestIn {
  language: string;
  engine: string;
  reference: string;
  hypothesis: string;
  latency_ms: number;
  category: string;
  environment: string;
  speaker: string;
  detected_ok: boolean | null;
  naturalness: number | null;
}

export interface VoiceTestOut extends Omit<VoiceTestIn, "detected_ok" | "naturalness"> {
  id: string;
  ts: string;
  wer: number;
  cer: number;
  detected_ok: boolean | null;
  naturalness: number | null;
}

export interface VoiceTestSummaryRow {
  language: string;
  engine: string;
  samples: number;
  avg_wer: number;
  avg_cer: number;
  avg_latency_ms: number;
  detection_accuracy: number | null;
  avg_naturalness: number | null;
  passes: boolean;
}

export interface VoiceTestSummary {
  threshold_wer: number;
  min_samples: number;
  rows: VoiceTestSummaryRow[];
}

export interface ModelCatalogEntry {
  id: string;
  kind: "stt" | "tts";
  name: string;
  license: string;
  cost: string;
  api_key: boolean;
  offline: boolean;
  gpu: string;
  ram: string;
  download: string;
  languages: string;
  status: string;
  installed: boolean;
}

// ---------- translation review (mirrors TranslationIn / TranslationOverride) ----------
export interface TranslationIn {
  language: string;
  key: string;
  value: string;
}

export interface TranslationOverride extends TranslationIn {
  updated_by: string;
  updated_at: string | null;
}

// ---------- waiting-room display (mirrors DisplayCall / DisplayDoctor / DisplayOut) ----------
export interface DisplayCall {
  doctor_id: string;
  doctor_name: string;
  token_label: string;
  status: string;
  language: string;
  called_at: string | null;
}

export interface DisplayDoctor {
  doctor_id: string;
  doctor_name: string;
  specialization: string;
  paused: boolean;
  now_serving: DisplayCall | null;
  up_next: string[];
  waiting: number;
}

export interface DisplayOut {
  clinic_name: string;
  ticker: string;
  announce_english: boolean;
  repeat: number;
  doctors: DisplayDoctor[];
  updated_at: string;
}

// ---------- admin master controls (mirrors AppointmentAdminUpdate / MasterResult) ----------
export interface AppointmentAdminUpdate {
  patient_name?: string;
  status?: string;
  notes?: string;
}

export interface MasterResult {
  ok: boolean;
  action: string;
  affected: number;
}
