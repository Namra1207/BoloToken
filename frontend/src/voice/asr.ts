// Modular speech recognition (STTProvider on the client side).
//   • "server"        → /api/voice/transcribe, server SpeechEngineManager picks the best engine
//                       (OpenAI Whisper → ElevenLabs Scribe → local faster-whisper) with fallback
//   • "local_whisper" → force the free, offline CPU engine on the server
//   • "web_speech"    → browser recognition (Chrome/Edge); unreliable on Android
//   • typing          → always available
// The AudioProcessor drives a real waveform and voice-activity detection (VAD) from ONE mic
// stream, so the patient is never cut off mid-sentence and silence never becomes "text".

export type EngineKind = "server" | "local_whisper" | "web_speech";
export type EnginePref = "auto" | EngineKind;

export interface AsrCallbacks {
  onPartial?: (text: string) => void;
  onLevel?: (bands: number[]) => void;
  onError?: (message: string) => void;
  onAutoStop?: () => void; // VAD detected the end of the sentence
}

export interface AsrResult {
  text: string;
  engine: string;
  latencyMs: number;
  heardSpeech: boolean;
}

export interface AsrEngine {
  kind: EngineKind;
  start(langCode: string, bcp47: string): Promise<void>;
  stop(): Promise<AsrResult>;
  abort(): void;
}

const PREF_KEY = "bolotoken.asr-engine";
export const getEnginePref = (): EnginePref => (localStorage.getItem(PREF_KEY) as EnginePref) || "auto";
export const setEnginePref = (p: EnginePref) => localStorage.setItem(PREF_KEY, p);

/* ---------------------------------------------------------------- AudioProcessor */
export interface AudioProcessor {
  stream: MediaStream;
  heardSpeech(): boolean;
  stop(): void;
}

const VAD = { threshold: 0.035, endSilenceMs: 1600, minSpeechMs: 350, noSpeechTimeoutMs: 9000 };

export async function openMic(cb: AsrCallbacks, withVad: boolean): Promise<AudioProcessor> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.6;
  src.connect(analyser);
  const freq = new Uint8Array(analyser.frequencyBinCount);
  const wave = new Uint8Array(analyser.fftSize);
  // adaptive noise floor: the first ~0.5 s calibrates against the room (fans, chatter)
  let floor = 0.01;
  let calibrated = 0;
  let speechMs = 0;
  let silenceMs = 0;
  let spoke = false;
  let last = performance.now();
  const begun = last;
  let raf = 0;
  let fired = false;

  const loop = () => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    analyser.getByteFrequencyData(freq);
    analyser.getByteTimeDomainData(wave);
    let sum = 0;
    for (let i = 0; i < wave.length; i++) {
      const v = (wave[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / wave.length);
    if (calibrated < 500) { floor = Math.max(floor, rms * 1.2); calibrated += dt; }
    const loud = rms > Math.max(VAD.threshold, floor * 1.8);
    if (loud) { speechMs += dt; silenceMs = 0; if (speechMs > VAD.minSpeechMs) spoke = true; }
    else silenceMs += dt;

    const bands: number[] = [];
    const step = Math.floor(freq.length / 2 / 24) || 1;
    for (let i = 0; i < 24; i++) {
      let s = 0;
      for (let j = 0; j < step; j++) s += freq[i * step + j] ?? 0;
      bands.push(Math.min(1, s / step / 150));
    }
    cb.onLevel?.(bands);

    if (withVad && !fired) {
      if ((spoke && silenceMs > VAD.endSilenceMs) || (!spoke && now - begun > VAD.noSpeechTimeoutMs)) {
        fired = true;
        cb.onAutoStop?.();
      }
    }
    raf = requestAnimationFrame(loop);
  };
  loop();
  return {
    stream,
    heardSpeech: () => spoke,
    stop() {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => undefined);
    },
  };
}

/* ---------------------------------------------------------------- server engine */
interface TranscribeOut { text: string; engine: string; latency_ms: number }

async function postAudio(blob: Blob, langCode: string, engine: string): Promise<TranscribeOut | null> {
  const form = new FormData();
  const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
  form.append("file", blob, `speech.${ext}`);
  const res = await fetch(`/api/voice/transcribe?language=${encodeURIComponent(langCode)}&engine=${engine}`, {
    method: "POST",
    body: form,
  });
  if (res.status === 422) return { text: "", engine, latency_ms: 0 };
  if (!res.ok) throw new Error(`transcribe ${res.status}`);
  return (await res.json()) as TranscribeOut;
}

function pickMime(): string {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return "";
}

export function createServerEngine(cb: AsrCallbacks, kind: "server" | "local_whisper"): AsrEngine {
  let mic: AudioProcessor | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let lang = "en";
  let previewTimer = 0;
  let previewBusy = false;
  let aborted = false;
  let stopping = false; // once stop() starts, late preview responses must never re-type text
  const serverEngine = kind === "local_whisper" ? "local_whisper" : "auto";

  const preview = async () => {
    // live transcription preview while the patient is still speaking (hosted engine only)
    if (stopping || previewBusy || !mic?.heardSpeech() || kind === "local_whisper" || chunks.length < 3) return;
    previewBusy = true;
    try {
      const out = await postAudio(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }), lang, serverEngine);
      if (out?.text && !aborted && !stopping) cb.onPartial?.(out.text);
    } catch { /* preview is best-effort */ }
    previewBusy = false;
  };

  return {
    kind,
    async start(langCode) {
      lang = langCode;
      aborted = false;
      stopping = false;
      mic = await openMic(cb, true);
      const mime = pickMime();
      recorder = mime ? new MediaRecorder(mic.stream, { mimeType: mime }) : new MediaRecorder(mic.stream);
      chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.start(400);
      previewTimer = window.setInterval(() => { void preview(); }, 3000);
    },
    async stop() {
      stopping = true;
      clearInterval(previewTimer);
      const started = performance.now();
      const blob = await new Promise<Blob>((resolve) => {
        if (!recorder || recorder.state === "inactive") return resolve(new Blob(chunks));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }));
        recorder.stop();
      });
      const heard = mic?.heardSpeech() ?? false;
      mic?.stop();
      mic = null;
      if (!heard || blob.size < 1200) return { text: "", engine: kind, latencyMs: 0, heardSpeech: heard };
      try {
        const out = await postAudio(blob, lang, serverEngine);
        return { text: (out?.text || "").trim(), engine: out?.engine || kind,
          latencyMs: Math.round(performance.now() - started), heardSpeech: true };
      } catch {
        cb.onError?.("engine_error");
        return { text: "", engine: kind, latencyMs: 0, heardSpeech: true };
      }
    },
    abort() {
      aborted = true;
      stopping = true;
      clearInterval(previewTimer);
      try { recorder?.stop(); } catch { /* idle */ }
      mic?.stop();
      mic = null;
    },
  };
}

/* ---------------------------------------------------------------- browser engine */
interface SRAlt { transcript: string }
interface SRResult { isFinal: boolean; 0: SRAlt; length: number }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SRLike {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type SRCtor = new () => SRLike;

function srCtor(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
export const webSpeechAvailable = () => srCtor() !== null;
const isAndroid = () => /Android/i.test(navigator.userAgent);

export function createWebSpeechEngine(cb: AsrCallbacks): AsrEngine | null {
  const Ctor = srCtor();
  if (!Ctor) return null;
  let rec: SRLike | null = null;
  let committed = ""; // text from finished recognition sessions (Chrome restarts on pauses)
  let sessionFinal = "";
  let interim = "";
  let stopped = false;
  let ended: (() => void) | null = null;
  let mic: AudioProcessor | null = null;
  let fatal = false;

  const full = () => `${committed} ${sessionFinal} ${interim}`.replace(/\s+/g, " ").trim();

  const startSession = (bcp47: string) => {
    rec = new Ctor();
    rec.lang = bcp47;
    // Android Chrome duplicates words in continuous mode — use single-shot sessions there.
    rec.continuous = !isAndroid();
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    sessionFinal = "";
    interim = "";
    rec.onresult = (e) => {
      if (stopped) return;
      // Rebuild from ALL results of this session (not just resultIndex) — avoids dropped words.
      let fin = "";
      let mid = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) fin += `${r[0].transcript} `;
        else mid += r[0].transcript;
      }
      sessionFinal = fin.trim();
      interim = mid.trim();
      cb.onPartial?.(full());
    };
    rec.onerror = (e) => {
      if (e.error === "aborted" || e.error === "no-speech") return;
      fatal = true;
      cb.onError?.(e.error === "not-allowed" || e.error === "service-not-allowed" ? "mic_denied"
        : e.error === "language-not-supported" ? "lang_unsupported" : "engine_error");
    };
    rec.onend = () => {
      // keep interim words too — Chrome often ends a session without finalising the last phrase
      committed = `${committed} ${sessionFinal || interim}`.trim();
      sessionFinal = "";
      interim = "";
      if (!stopped && !fatal) {
        try { startSession(bcp47); return; } catch { /* fallthrough */ }
      }
      ended?.();
    };
    rec.start();
  };

  return {
    kind: "web_speech",
    async start(_langCode, bcp47) {
      committed = "";
      stopped = false;
      fatal = false;
      // A second mic consumer starves recognition on Android — waveform only on desktop.
      if (!isAndroid()) {
        try { mic = await openMic(cb, false); } catch { mic = null; }
      }
      startSession(bcp47);
    },
    async stop() {
      stopped = true;
      const t0 = performance.now();
      // wait for the engine to flush its final result instead of returning too early
      await new Promise<void>((resolve) => {
        ended = resolve;
        try { rec?.stop(); } catch { resolve(); }
        setTimeout(resolve, 1800);
      });
      mic?.stop();
      mic = null;
      const text = full() || committed;
      return { text: text.trim(), engine: "web_speech", latencyMs: Math.round(performance.now() - t0), heardSpeech: Boolean(text) };
    },
    abort() {
      stopped = true;
      try { rec?.abort(); } catch { /* idle */ }
      mic?.stop();
      mic = null;
    },
  };
}

/* ---------------------------------------------------------------- engine selection */
export interface VoiceStatus {
  server_asr: boolean;
  default_stt: string | null;
  stt_engines: { id: string; label: string; available: boolean }[];
  server_tts: boolean;
  server_tts_languages: string[];
  basic_tts_languages: string[];
  elevenlabs_problem: string;
}

let statusCache: Promise<VoiceStatus | null> | null = null;
export function voiceStatus(): Promise<VoiceStatus | null> {
  if (!statusCache) {
    statusCache = import("@/lib/api")
      .then(({ apiGet }) => apiGet<VoiceStatus>("/voice/status"))
      .catch(() => { statusCache = null; return null; });
  }
  return statusCache;
}

export async function pickEngine(pref: EnginePref, cb: AsrCallbacks): Promise<AsrEngine | null> {
  const st = await voiceStatus();
  const canRecord = typeof MediaRecorder !== "undefined";
  const localOk = st?.stt_engines.some((e) => e.id === "local_whisper" && e.available) ?? false;
  if (pref === "web_speech") return createWebSpeechEngine(cb);
  if (pref === "local_whisper" && canRecord && localOk) return createServerEngine(cb, "local_whisper");
  if (canRecord && st?.server_asr) return createServerEngine(cb, "server");
  return createWebSpeechEngine(cb); // typing fallback when this is null
}
