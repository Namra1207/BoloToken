// Patient booking: language picker → voice/text conversation (state machine in
// voice/conversation.ts) → review → explicit confirm → token. No patient login.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  Bot, Check, Globe, Keyboard, Pencil, RotateCcw, Search, Send, Stethoscope, Volume2, VolumeX, X,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { MicOrb, Waveform, type OrbState } from "@/components/MicOrb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useLang } from "@/i18n";
import { LANGUAGES, voiceCaps, type Language } from "@/i18n/languages";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiGet, apiPost } from "@/lib/api";
import { dateLabel, num } from "@/lib/format";
import type { Appointment, DoctorPublic } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Conversation, type Effect, type Suggestion } from "@/voice/conversation";
import { getEnginePref, pickEngine, setEnginePref, type AsrEngine, type EnginePref } from "@/voice/asr";
import { speaker } from "@/voice/tts";

const MAX_RECORD_SECS = 45;
const DRAFT_KEY = "bolotoken.draft";

interface Msg { id: number; role: "assistant" | "user"; text: string }

function logVoice(body: Record<string, unknown>) {
  void apiPost("/voice/session", body).catch(() => undefined);
}

function SupportBadge({ l }: { l: Language }) {
  const { t } = useLang();
  const map = {
    tested: ["bg-[#D1FAE5] text-[#065F46]", t("voiceTested")],
    partial: ["bg-[#FEF3C7] text-[#92400E]", t("voicePartial")],
    text: ["bg-[#E2E8F0] text-[#475569]", t("voiceText")],
  } as const;
  const [cls, label] = map[l.support];
  return <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", cls)}>{label}</span>;
}

function LanguagePicker({ onDone }: { onDone: () => void }) {
  const { setLang, recent, t } = useLang();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? LANGUAGES.filter((l) => l.name.toLowerCase().includes(s) || l.native.includes(q.trim()) || l.code === s) : LANGUAGES;
  }, [q]);
  const pick = (code: string) => { setLang(code); onDone(); };

  return (
    <div className="mx-auto max-w-4xl" data-testid="language-picker">
      <h1 className="font-heading text-3xl font-bold text-[#092957]">{t("langTitle")}</h1>
      <p className="mt-1 text-sm text-[#505F79]">{t("langSub")}</p>
      <div className="relative mt-5">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
        <Input data-testid="language-search-input" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={`${t("searchLang")} — Gujarati, ગુજરાતી, हिन्दी…`} className="h-12 rounded-xl bg-white pl-10" />
      </div>
      {recent.length > 0 && !q && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#718096]">{t("recentLangs")}</span>
          {recent.map((c) => {
            const l = LANGUAGES.find((x) => x.code === c);
            return l ? (
              <button key={c} onClick={() => pick(c)} data-testid={`recent-lang-${c}`}
                className="script-native rounded-full border border-[#08AFA0]/40 bg-white px-3 py-1 text-sm text-[#092957] hover:bg-[#E6FFFA]">
                {l.native}
              </button>
            ) : null;
          })}
        </div>
      )}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {list.map((l, i) => (
          <motion.button key={l.code} type="button" onClick={() => pick(l.code)} data-testid={`lang-option-${l.code}`}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.02, 0.4) }}
            whileHover={{ y: -3 }} whileTap={{ scale: 0.97 }}
            className="flex flex-col items-start rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left shadow-xs transition-colors hover:border-[#08AFA0]"
            dir={l.rtl ? "rtl" : "ltr"}>
            <span className="script-native text-xl font-semibold text-[#092957]">{l.native}</span>
            <span className="text-xs text-[#718096]">{l.name}{l.schedule ? "" : " · additional"}</span>
            <span className="mt-2"><SupportBadge l={l} /></span>
          </motion.button>
        ))}
      </div>
      <p className="mt-5 text-xs text-[#718096]">
        Voice "tested" = English, Hindi, Gujarati, Kannada (speech in and natural speech out verified). "Partial" = a speech engine covers it, not native-speaker tested.
        "Text support" = translated interface; please type. 22 Eighth-Schedule languages + English, Bhojpuri, Rajasthani.
      </p>
    </div>
  );
}

function ConversationView({ onChangeLang }: { onChangeLang: () => void }) {
  const { t, lang, dir } = useLang();
  const navigate = useNavigate();
  const conv = useRef(new Conversation(lang.code));
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [orb, setOrb] = useState<OrbState>("idle");
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showDoctors, setShowDoctors] = useState(true);
  const [step, setStep] = useState(conv.current.step);
  const [muted, setMuted] = useState(speaker.isMuted());
  const [secs, setSecs] = useState(0);
  const [booking, setBooking] = useState(false);
  const engine = useRef<AsrEngine | null>(null);
  const [enginePref, setPref] = useState<EnginePref>(getEnginePref());
  const [booked, setBooked] = useState<Appointment[]>([]);
  const stopRef = useRef<() => void>(() => undefined);
  const bands = useRef<number[] | null>(null);
  const autoSend = useRef<number | null>(null);
  const started = useRef(false);
  const sessionStart = useRef(Date.now());
  const msgId = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const { data: doctors } = useQuery({ queryKey: ["doctors"], queryFn: () => apiGet<DoctorPublic[]>("/doctors"), retry: 1 });
  const caps = voiceCaps(lang.code);
  const voiceOk = caps.stt !== "none";

  const push = (role: Msg["role"], text: string) => setMsgs((m) => [...m, { id: ++msgId.current, role, text }]);

  const say = useCallback(async (text: string) => {
    push("assistant", text);
    setOrb("speaking");
    await speaker.speak(text, lang.code);
    setOrb("idle");
  }, [lang.code]);

  const applyEffect = useCallback(async (eff: Effect) => {
    setSuggestions(eff.suggestions ?? []);
    setShowDoctors(Boolean(eff.showDoctorList) || conv.current.step === "doctor");
    setStep(conv.current.step);
    const c = conv.current;
    if (c.step !== "cancelled" && c.step !== "done") {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ lang: lang.code, data: c.data })); // offline-safe draft
    }
    let text = t(eff.reply, eff.params);
    if (c.step === "review" && eff.reply === "reviewTitle") text = `${t("reviewTitle")}. ${t("confirmBooking")}`;
    await say(text);
  }, [lang.code, say, t]);

  const book = useCallback(async () => {
    const d = conv.current.data;
    if (!d.doctorId || !d.patientName || !d.phone || booking) return;
    setBooking(true);
    try {
      const appt = await apiPost<Appointment>("/appointments", {
        doctor_id: d.doctorId, patient_name: d.patientName, phone: d.phone, language: lang.code,
        source: msgs.some((m) => m.role === "user") && voiceOk ? "voice" : "text",
      });
      localStorage.removeItem(DRAFT_KEY);
      logVoice({ kind: "session", language: lang.code, engine: engine.current?.kind ?? "text", success: true,
        booking_completed: true, duration_ms: Date.now() - sessionStart.current, intent: "book" });
      setBooked((b) => (b.some((x) => x.id === appt.id) ? b : [...b, appt]));
      const offer = conv.current.offerFamily();
      setSuggestions(offer.suggestions ?? []);
      setShowDoctors(false);
      setStep(conv.current.step);
      await say(`${t("tokenTitle")}: ${appt.token_label}. ${t(offer.reply)}`);
    } catch (e) {
      conv.current.step = "review";
      setStep("review");
      const closed = e instanceof Error && "status" in e && (e as { status: number }).status === 423;
      toast.error(closed ? t("bookingClosed") : navigator.onLine ? t("bookingFailed") : t("offline"));
    } finally {
      setBooking(false);
    }
  }, [booking, lang.code, msgs, say, t, voiceOk]);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || orb === "processing") return;
    if (autoSend.current) { clearTimeout(autoSend.current); autoSend.current = null; }
    setInput("");
    push("user", text);
    setOrb("processing");
    try {
      const eff = await conv.current.handle(text);
      setOrb("idle");
      await applyEffect(eff);
      if (conv.current.step === "done") await book();
      if (conv.current.step === "cancelled") {
        localStorage.removeItem(DRAFT_KEY);
        logVoice({ kind: "session", language: lang.code, engine: engine.current?.kind ?? "text", success: false,
          failure_reason: "abandoned", duration_ms: Date.now() - sessionStart.current });
      }
    } catch {
      setOrb("idle");
      toast.error(navigator.onLine ? t("errorGeneric") : t("offline"));
    }
  }, [applyEffect, book, lang.code, orb, t]);

  const chooseDoctor = useCallback(async (d: DoctorPublic) => {
    push("user", d.name);
    await applyEffect(await conv.current.chooseDoctor(d));
  }, [applyEffect]);

  const onSuggestion = (s: Suggestion) => {
    if (s.kind === "doctor" && s.doctorId) {
      const d = doctors?.find((x) => x.id === s.doctorId);
      if (d) void chooseDoctor(d);
      return;
    }
    void send(s.kind === "yes" ? t("yes") : t("no"));
  };

  // welcome once (StrictMode-safe), resume a saved draft when present
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      await say(`${t("assistantWelcome")} ${t("assistantWelcomeSub")}`);
    })();
  }, [say, t]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: 99999, behavior: "smooth" }); }, [msgs]);

  useEffect(() => {
    if (orb !== "listening") return;
    const timer = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [orb]);

  const stopRecording = useCallback(async () => {
    const eng = engine.current;
    engine.current = null;
    bands.current = null;
    if (!eng) return;
    setOrb("processing");
    let text = "";
    let heard = false;
    try {
      const res = await eng.stop();
      text = res.text;
      heard = res.heardSpeech;
      if (eng.kind === "web_speech") logVoice({ kind: "asr", language: lang.code, engine: "web_speech",
        success: Boolean(text), failure_reason: text ? "" : "empty_transcript", duration_ms: res.latencyMs });
    } catch { text = ""; }
    setOrb("idle");
    if (!text) { toast.message(heard ? t("engineError") : t("tapToSpeak")); return; }
    // let the patient review/correct the transcript; auto-send after a short pause
    setInput(text);
    autoSend.current = window.setTimeout(() => { void send(text); }, 1800);
  }, [lang.code, secs, send, t]);

  useEffect(() => { stopRef.current = () => { void stopRecording(); }; }, [stopRecording]);
  useEffect(() => () => engine.current?.abort(), []);

  useEffect(() => {
    if (orb === "listening" && secs >= MAX_RECORD_SECS) void stopRecording();
  }, [orb, secs, stopRecording]);

  const startRecording = async () => {
    speaker.stop();
    setSecs(0);
    try {
      if (autoSend.current) { clearTimeout(autoSend.current); autoSend.current = null; }
      setInput("");
      const eng = await pickEngine(enginePref, {
        onPartial: (p) => setInput(p),
        onLevel: (b) => { bands.current = b; },
        onAutoStop: () => stopRef.current(),
        onError: (m) => {
          if (m === "mic_denied") toast.error(t("micDenied"));
          else if (m === "lang_unsupported") toast.message(t("sttNone"));
          else toast.message(t("engineError"));
          logVoice({ kind: "asr", language: lang.code, engine: "web_speech", success: false, failure_reason: m });
        },
      });
      if (!eng) { toast.error(t("engineError")); return; }
      engine.current = eng;
      await eng.start(lang.code, lang.bcp47);
      setOrb("listening");
    } catch {
      toast.error(t("micDenied"));
      setOrb("idle");
    }
  };

  const toggleMic = () => (orb === "listening" ? void stopRecording() : void startRecording());

  const restart = () => {
    speaker.stop();
    conv.current = new Conversation(lang.code);
    setMsgs([]);
    setSuggestions([]);
    setShowDoctors(true);
    setStep("doctor");
    localStorage.removeItem(DRAFT_KEY);
    void say(`${t("assistantWelcome")} ${t("assistantWelcomeSub")}`);
  };

  const data = conv.current.data;
  const chosen = doctors?.find((d) => d.id === data.doctorId);
  const orbLabel = { idle: voiceOk ? t("tapToSpeak") : t("voiceText"), listening: t("listening"), processing: t("processing"), speaking: t("speaking") }[orb];

  return (
    <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1fr_340px]" dir={dir} data-testid="conversation-view">
      <section className="flex min-h-[70svh] flex-col rounded-3xl border border-[#E2E8F0] bg-white/90 shadow-sm">
        <header className="flex items-center justify-between border-b border-[#EDF2F7] px-5 py-3">
          <div className="flex items-center gap-3">
            <motion.span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#123B78] to-[#08AFA0] text-white"
              animate={orb === "speaking" ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={{ duration: 0.8, repeat: orb === "speaking" ? Infinity : 0 }}>
              <Bot className="h-5 w-5" />
            </motion.span>
            <div>
              <p className="font-heading text-sm font-semibold text-[#092957]">BoloToken Assistant</p>
              <button onClick={onChangeLang} data-testid="change-language-button" className="flex items-center gap-1 text-xs text-[#08AFA0] hover:underline">
                <Globe className="h-3 w-3" /> <span className="script-native">{lang.native}</span> · {lang.name}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" data-testid="replay-voice-button" aria-label="Replay" onClick={() => speaker.replay()}><RotateCcw className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon-sm" data-testid="mute-toggle-button" aria-label={muted ? t("unmute") : t("mute")}
              onClick={() => { speaker.setMuted(!muted); setMuted(!muted); }}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="sm" data-testid="restart-conversation-button" onClick={restart} className="text-xs">{t("restart")}</Button>
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-5 py-5" data-testid="chat-transcript" aria-live="polite">
          <AnimatePresence initial={false}>
            {msgs.map((m) => (
              <motion.div key={m.id} initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 320, damping: 28 }}
                className={cn("script-native max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed",
                  m.role === "assistant" ? "rounded-tl-sm border border-[#D9ECFB] bg-[#EDF5FD] text-[#092957]" : "ms-auto rounded-tr-sm bg-[#08AFA0] text-white")}
                data-testid={m.role === "assistant" ? "assistant-message" : "user-message"}>
                {m.text}
              </motion.div>
            ))}
          </AnimatePresence>

          {step === "review" && (
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-[#08AFA0]/40 bg-white p-5 shadow-md" data-testid="review-card">
              <p className="font-heading font-semibold text-[#092957]">{t("reviewTitle")}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-[#718096]">{t("reviewName")}</dt><dd className="font-medium" data-testid="review-name">{data.patientName}</dd>
                <dt className="text-[#718096]">{t("reviewDoctor")}</dt><dd className="font-medium" data-testid="review-doctor">{data.doctorName}</dd>
                <dt className="text-[#718096]">{t("reviewPhone")}</dt><dd className="font-mono" data-testid="review-phone">•••••{data.phone?.slice(-3)}</dd>
                <dt className="text-[#718096]">{t("reviewDate")}</dt><dd>{dateLabel(new Date().toISOString(), lang.code)}</dd>
                <dt className="text-[#718096]">{t("reviewType")}</dt><dd>Walk-in · OPD</dd>
                <dt className="text-[#718096]">{t("reviewQueuePos")}</dt><dd>{num(chosen?.waiting_today ?? 0, lang.code)}</dd>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button data-testid="confirm-booking-button" disabled={booking} onClick={() => { conv.current.step = "done"; void book(); }}
                  className="rounded-xl bg-[#08AD59] hover:bg-[#07984F]"><Check className="mr-1 h-4 w-4" /> {t("yes")} — {t("confirmBooking")}</Button>
                <Button variant="outline" data-testid="edit-name-button" onClick={() => { conv.current.step = "name"; setStep("name"); void say(t("askName")); }}><Pencil className="mr-1 h-3.5 w-3.5" />{t("reviewName")}</Button>
                <Button variant="outline" data-testid="edit-phone-button" onClick={() => { conv.current.step = "phone"; setStep("phone"); void say(t("askPhone")); }}><Pencil className="mr-1 h-3.5 w-3.5" />{t("reviewPhone")}</Button>
                <Button variant="outline" data-testid="edit-doctor-button" onClick={() => { conv.current.step = "doctor"; setStep("doctor"); setShowDoctors(true); void say(t("whichDoctor")); }}><Pencil className="mr-1 h-3.5 w-3.5" />{t("reviewDoctor")}</Button>
                <Button variant="ghost" data-testid="cancel-flow-button" onClick={() => void send(t("cancelBooking"))} className="text-[#E5484D]"><X className="mr-1 h-3.5 w-3.5" />{t("cancelBooking")}</Button>
              </div>
            </motion.div>
          )}
          {booked.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-[#08AD59]/40 bg-[#F0FDF4] p-5" data-testid="booked-tokens-card">
              <p className="font-heading font-semibold text-[#065F46]">{t("familyTokensTitle")} ({num(booked.length, lang.code)})</p>
              <div className="mt-3 space-y-2">
                {booked.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded-xl bg-white px-4 py-2.5 shadow-xs" data-testid={`booked-token-${a.token_label}`}>
                    <div>
                      <p className="font-mono text-lg font-bold text-[#092957]">{a.token_label}</p>
                      <p className="text-xs text-[#505F79]">{a.patient_name} · {a.doctor_name}</p>
                    </div>
                    <Button size="sm" variant="outline" data-testid={`view-token-${a.token_label}`} onClick={() => navigate(`/token/${a.id}`)}>{t("viewToken")}</Button>
                  </div>
                ))}
              </div>
              {(step === "family_offer" || step === "finished") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" data-testid="add-family-member-button" className="rounded-xl bg-[#08AFA0] hover:bg-[#07998B]"
                    onClick={() => { push("user", t("addFamily")); void applyEffect(conv.current.startFamily()); }}>{t("addFamily")}</Button>
                  <Button size="sm" variant="outline" data-testid="open-first-token-button" onClick={() => navigate(`/token/${booked[0].id}`)}>{t("viewToken")} →</Button>
                </div>
              )}
            </motion.div>
          )}
          {step === "cancelled" && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F6F8FA] p-4 text-sm">
              <Button onClick={restart} data-testid="start-new-booking-button" className="rounded-xl bg-[#123B78]">{t("restart")}</Button>
            </div>
          )}
        </div>

        {suggestions.length > 0 && step !== "review" && (
          <div className="flex flex-wrap gap-2 px-5 pb-2">
            {suggestions.map((s, i) => (
              <button key={i} onClick={() => onSuggestion(s)} data-testid={`quick-reply-${s.kind}-${i}`}
                className="rounded-full border border-[#08AFA0] bg-white px-4 py-1.5 text-sm font-medium text-[#067A70] hover:bg-[#E6FFFA]">
                {s.label === "__yes__" ? t("yes") : s.label === "__no__" ? t("no") : s.label}
              </button>
            ))}
          </div>
        )}

        <footer className="border-t border-[#EDF2F7] px-5 py-4">
          <div className="flex flex-col items-center gap-3">
            <MicOrb state={orb} onClick={voiceOk ? toggleMic : undefined} disabled={!voiceOk || orb === "processing" || booking} />
            <p className="text-sm font-medium text-[#505F79]" data-testid="voice-state-label">
              {orbLabel}{orb === "listening" && <span className="ms-2 font-mono text-[#08AFA0]" data-testid="recording-timer">0:{String(secs).padStart(2, "0")} / 0:{MAX_RECORD_SECS}</span>}
            </p>
            {orb === "listening" && <Waveform active getBands={() => bands.current} />}
            {!voiceOk && <p className="text-center text-xs text-[#718096]" data-testid="stt-none-note">{t("sttNone")}</p>}
            {voiceOk && caps.stt !== "verified" && orb === "idle" && <p className="text-center text-xs text-[#B45309]" data-testid="stt-limited-note">{t("sttLimited")}</p>}
            {autoSend.current !== null && input && <p className="text-center text-xs text-[#067A70]" data-testid="transcript-edit-hint">{t("editTranscript")}</p>}
            {voiceOk && (
              <div className="flex items-center gap-2 text-xs text-[#718096]">
                <span>{t("voiceEngine")}</span>
                <Select value={enginePref} onValueChange={(v: string) => { setPref(v as EnginePref); setEnginePref(v as EnginePref); }}>
                  <SelectTrigger className="h-8 w-48 text-xs" data-testid="asr-engine-select"><SelectValue>{(v) => ({ auto: t("engineAuto"), server: t("engineServer"), local_whisper: t("engineLocal"), web_speech: t("engineBrowser") } as Record<string, string>)[v as string]}</SelectValue></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto" data-testid="asr-engine-auto">{t("engineAuto")}</SelectItem>
                    <SelectItem value="server" data-testid="asr-engine-server">{t("engineServer")}</SelectItem>
                    <SelectItem value="local_whisper" data-testid="asr-engine-local">{t("engineLocal")}</SelectItem>
                    <SelectItem value="web_speech" data-testid="asr-engine-browser">{t("engineBrowser")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <div className="relative flex-1">
              <Keyboard className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <Input data-testid="chat-text-input" value={input} dir={dir}
                onChange={(e) => { if (autoSend.current) { clearTimeout(autoSend.current); autoSend.current = null; } setInput(e.target.value); }}
                placeholder={step === "phone" ? "98XXXXXXXX" : t("typeHere")} inputMode={step === "phone" ? "tel" : "text"}
                className="script-native h-12 rounded-xl ps-10" />
            </div>
            <Button type="submit" data-testid="chat-send-button" disabled={!input.trim() || orb === "processing"} className="h-12 rounded-xl bg-[#123B78] px-5 hover:bg-[#092957]">
              <Send className="h-4 w-4" /><span className="ms-1 hidden sm:inline">{t("send")}</span>
            </Button>
          </form>
        </footer>
      </section>

      <aside className={cn("space-y-3", !showDoctors && "hidden lg:block")} data-testid="doctor-directory">
        <p className="flex items-center gap-2 font-heading font-semibold text-[#092957]"><Stethoscope className="h-4 w-4 text-[#08AFA0]" /> {t("chooseFromList")}</p>
        {!doctors && [0, 1, 2].map((i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}
        {doctors?.map((d) => (
          <motion.button key={d.id} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }} onClick={() => void chooseDoctor(d)}
            disabled={step === "review" || booking} data-testid={`doctor-card-${d.id}`}
            className={cn("w-full rounded-2xl border bg-white p-4 text-start shadow-xs transition-colors hover:border-[#08AFA0]",
              data.doctorId === d.id ? "border-[#08AFA0] ring-2 ring-[#08AFA0]/30" : "border-[#E2E8F0]")}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-heading font-semibold text-[#092957]">{d.name}</p>
                <p className="text-xs text-[#505F79]">{d.specialization}</p>
              </div>
              {d.paused ? <Badge variant="outline" className="border-[#F59E0B] text-[#B45309]">Paused</Badge>
                : <Badge className="bg-[#E6FFFA] text-[#067A70]">{num(d.waiting_today, lang.code)} waiting</Badge>}
            </div>
            <p className="mt-2 text-xs text-[#718096]">{d.start_time}–{d.end_time} · ~{d.avg_consult_mins} min / patient</p>
          </motion.button>
        ))}
        <p className="text-xs text-[#718096]">The assistant helps with booking and clinic info only — it does not give medical advice.</p>
      </aside>
    </div>
  );
}

export default function Book() {
  const [picking, setPicking] = useState(true);
  return (
    <div className="hero-gradient min-h-svh px-4 py-6" data-testid="book-page">
      <div className="mx-auto mb-6 flex max-w-6xl items-center justify-between">
        <Link to="/" aria-label="Home"><Logo size={40} /></Link>
        <Link to="/track" className="text-sm font-medium text-[#123B78] hover:underline" data-testid="nav-track-link">Track token</Link>
      </div>
      {picking ? <LanguagePicker onDone={() => setPicking(false)} /> : <ConversationView onChangeLang={() => { speaker.stop(); setPicking(true); }} />}
    </div>
  );
}
