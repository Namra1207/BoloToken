// Assistant voice. Preference order per language:
//   1. server TTS (ElevenLabs multilingual_v2) for languages it genuinely supports
//   2. browser speechSynthesis — ONLY with a voice matching that language
//   3. no audio (text stays on screen) — never read Gujarati with an English voice.
// Sentences queue in order; mute/replay; UI updates never truncate speech.

import { apiGet } from "@/lib/api";

const MUTE_KEY = "bolotoken.muted";

class Speaker {
  private muted = localStorage.getItem(MUTE_KEY) === "1";
  private chain: Promise<void> = Promise.resolve();
  private ctx: AudioContext | null = null;
  private serverLangs: string[] | null = null;
  private last = { text: "", lang: "en" };

  isMuted() { return this.muted; }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    if (m) this.stop();
  }

  stop() {
    try { window.speechSynthesis?.cancel(); } catch { /* unsupported */ }
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.chain = Promise.resolve();
  }

  replay() {
    if (this.last.text) void this.speak(this.last.text, this.last.lang);
  }

  speak(text: string, lang: string): Promise<void> {
    this.last = { text, lang };
    if (this.muted || !text.trim()) return Promise.resolve();
    const run = this.chain.then(() => this.speakAll(text, lang)).catch(() => undefined);
    this.chain = run;
    return run;
  }

  private async speakAll(text: string, lang: string) {
    const parts = text.split(/(?<=[।.!?؟])\s+/).filter((s) => s.trim());
    for (const sentence of parts.length ? parts : [text]) {
      if (this.muted) return;
      if (!(await this.speakOne(sentence, lang))) return; // no compatible voice: stay silent
    }
  }

  private async speakOne(text: string, lang: string): Promise<boolean> {
    if (this.serverLangs === null) {
      try {
        const st = await apiGet<{ server_tts: boolean; server_tts_languages: string[] }>("/voice/status");
        this.serverLangs = st.server_tts ? st.server_tts_languages : [];
      } catch {
        this.serverLangs = [];
      }
    }
    if (this.serverLangs.includes(lang)) {
      if (await this.speakServer(text, lang).catch(() => false)) return true;
      this.serverLangs = []; // server voice failing — stop retrying, use matching browser voices
    }
    return this.speakBrowser(text, lang);
  }

  private async speakServer(text: string, lang: string): Promise<boolean> {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language: lang }),
    });
    if (!res.ok) return false;
    const buf = await res.arrayBuffer();
    const ctx = new AudioContext();
    this.ctx = ctx;
    try {
      const audio = await ctx.decodeAudioData(buf);
      return await new Promise<boolean>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = audio;
        src.connect(ctx.destination);
        src.onended = () => { ctx.close().catch(() => undefined); resolve(true); };
        src.start();
      });
    } catch {
      ctx.close().catch(() => undefined);
      return false;
    }
  }

  private async speakBrowser(text: string, lang: string): Promise<boolean> {
    const synth = window.speechSynthesis;
    if (!synth) return false;
    let voices = synth.getVoices();
    for (let i = 0; !voices.length && i < 10; i++) {
      await new Promise((r) => setTimeout(r, 120)); // voices load lazily
      voices = synth.getVoices();
    }
    const norm = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
    const voice =
      voices.find((v) => norm(v) === `${lang}-in`) ??
      voices.find((v) => norm(v).startsWith(`${lang}-`)) ??
      voices.find((v) => norm(v) === lang);
    if (!voice) return false;
    return new Promise<boolean>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.97;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      synth.speak(u);
    });
  }
}

export const speaker = new Speaker();
