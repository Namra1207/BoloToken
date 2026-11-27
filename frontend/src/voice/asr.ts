// Modular speech recognition: engine #1 is the browser (Web Speech API), engine #2 is the
// server (ElevenLabs Scribe via /api/voice/transcribe), engine #3 is typing (always present).
// A failed engine never breaks booking — we degrade with clear status, never fake transcripts.

export type EngineKind = "web_speech" | "server" | "text";

export interface AsrCallbacks {
  onPartial?: (text: string) => void;
  onLevel?: (bands: number[]) => void; // real mic amplitude for the waveform
  onError?: (message: string) => void;
}

export interface AsrEngine {
  kind: EngineKind;
  start(langBcp47: string): Promise<void>;
  stop(): Promise<string>; // resolves with the final transcript ("" if nothing)
}

/* ---------- minimal typings for the non-standard Web Speech API ---------- */
interface SpeechRecognitionAlternativeLike { transcript: string }
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
  length: number;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [i: number]: SpeechRecognitionResultLike };
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechend: (() => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function webSpeechAvailable(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export async function serverAsrAvailable(): Promise<boolean> {
  try {
    const { apiGet } = await import("@/lib/api");
    const status = await apiGet<{ server_asr: boolean }>("/voice/status");
    return status.server_asr;
  } catch {
    return false;
  }
}

/* ---------- real mic level meter (independent of the ASR engine) ---------- */
export interface LevelMeter {
  stop(): void;
}

export async function startLevelMeter(onLevel: (bands: number[]) => void): Promise<LevelMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 64;
  analyser.smoothingTimeConstant = 0.75;
  src.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  let raf = 0;
  const loop = () => {
    analyser.getByteFrequencyData(data);
    const bands: number[] = [];
    const step = Math.floor(data.length / 24) || 1;
    for (let i = 0; i < 24; i++) {
      let sum = 0;
      for (let j = 0; j < step; j++) sum += data[i * step + j] ?? 0;
      bands.push(Math.min(1, sum / step / 160));
    }
    onLevel(bands);
    raf = requestAnimationFrame(loop);
  };
  loop();
  return {
    stop() {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => undefined);
    },
  };
}

/* ---------- engine 1: browser Web Speech ---------- */
export function createWebSpeechEngine(cb: AsrCallbacks): AsrEngine | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;
  let rec: SpeechRecognitionLike | null = null;
  let finalText = "";
  let stopped = false;

  return {
    kind: "web_speech",
    async start(langBcp47: string) {
      finalText = "";
      stopped = false;
      rec = new Ctor();
      rec.lang = langBcp47;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript + " ";
          else interim += r[0].transcript;
        }
        cb.onPartial?.((finalText + interim).trim());
      };
      rec.onerror = (e) => {
        if (stopped && e.error === "aborted") return;
        const msg = e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "mic_denied" : e.error === "no-speech" ? "" : "engine_error";
        if (msg) cb.onError?.(msg);
      };
      rec.onend = () => {
        // Chrome ends the session on silence — restart until the user stops us, so
        // natural pauses never cut anyone off.
        if (!stopped) {
          try { rec?.start(); } catch { /* restarting too fast */ }
        }
      };
      rec.start();
    },
    async stop() {
      stopped = true;
      try { rec?.stop(); } catch { /* already stopped */ }
      return finalText.trim();
    },
  };
}

/* ---------- engine 2: server transcription (MediaRecorder → /api/voice/transcribe) ---------- */
export function createServerEngine(cb: AsrCallbacks, languageCode: string): AsrEngine {
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let stream: MediaStream | null = null;
  let meter: LevelMeter | null = null;
  const started = Date.now();

  return {
    kind: "server",
    async start() {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // reuse the same stream for the visualizer
      try { meter = await startLevelMeter(cb.onLevel ?? (() => undefined)); } catch { /* visual-only */ }
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunks = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.start(500);
    },
    async stop() {
      const blob = await new Promise<Blob>((resolve) => {
        if (!recorder) return resolve(new Blob());
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }));
        recorder.stop();
      });
      meter?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      if (blob.size < 512) return "";
      const { apiPost } = await import("@/lib/api");
      const form = new FormData();
      form.append("file", blob, "speech.webm");
      const res = await fetch(`/api/voice/transcribe?language=${encodeURIComponent(languageCode)}`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        cb.onError?.("engine_error");
        return "";
      }
      const out = (await res.json()) as { text: string };
      void started;
      return (out.text || "").trim();
    },
  };
}

/* ---------- engine selection ---------- */
export interface EngineStatus {
  webSpeech: boolean;
  server: boolean;
  text: boolean;
}

export async function pickEngine(languageCode: string, cb: AsrCallbacks): Promise<AsrEngine | null> {
  const web = createWebSpeechEngine(cb);
  if (web) return web;
  if (await serverAsrAvailable()) return createServerEngine(cb, languageCode);
  return null; // typing fallback still works
}
