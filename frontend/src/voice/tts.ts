// TTSProvider (client side). Preference order per language:
//   1. premium server voice (ElevenLabs multilingual v2) where it genuinely covers the language
//   2. browser speechSynthesis — ONLY with a voice that matches the language
//   3. basic server voice (OpenAI tts-1) — intelligible, English-accented; labelled as such
//   4. no audio (text stays on screen) — never read Gujarati with an English voice
// Sentences queue in order; mute/replay/stop; short phrases are cached in memory.

import { voiceStatus } from "./asr";

const MUTE_KEY = "bolotoken.muted";
type Tier = "premium" | "basic";

class Speaker {
  private muted = localStorage.getItem(MUTE_KEY) === "1";
  private chain: Promise<void> = Promise.resolve();
  private audio: HTMLAudioElement | null = null;
  private generation = 0;
  private last = { text: "", lang: "en" };
  private failed = new Set<Tier>();
  private cache = new Map<string, string>();
  lastEngine = "";

  isMuted() { return this.muted; }

  setMuted(m: boolean) {
    this.muted = m;
    localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    if (m) this.stop();
  }

  stop() {
    this.generation += 1;
    try { window.speechSynthesis?.cancel(); } catch { /* unsupported */ }
    if (this.audio) { this.audio.pause(); this.audio = null; }
    this.chain = Promise.resolve();
  }

  replay() {
    if (this.last.text) void this.speak(this.last.text, this.last.lang);
  }

  speak(text: string, lang: string): Promise<void> {
    this.last = { text, lang };
    if (this.muted || !text.trim()) return Promise.resolve();
    const gen = this.generation;
    const run = this.chain.then(() => this.speakAll(text, lang, gen)).catch(() => undefined);
    this.chain = run;
    return run;
  }

  /** Speak even when muted (TV announcements, voice previews). */
  announce(text: string, lang: string): Promise<void> {
    const gen = this.generation;
    const run = this.chain.then(() => this.speakAll(text, lang, gen, true)).catch(() => undefined);
    this.chain = run;
    return run;
  }

  private async speakAll(text: string, lang: string, gen: number, force = false) {
    const st = await voiceStatus();
    const premium = st?.server_tts_languages.includes(lang) && !this.failed.has("premium");
    const basic = st?.basic_tts_languages.includes(lang) && !this.failed.has("basic");
    if (premium && (await this.speakServer(text, lang, "premium", gen))) return;
    const parts = text.split(/(?<=[।.!?؟])\s+/).filter((s) => s.trim());
    if (this.browserVoice(lang)) {
      for (const s of parts.length ? parts : [text]) {
        if (gen !== this.generation || (!force && this.muted)) return;
        await this.speakBrowser(s, lang);
      }
      return;
    }
    if (basic) await this.speakServer(text, lang, "basic", gen);
  }

  private async speakServer(text: string, lang: string, tier: Tier, gen: number): Promise<boolean> {
    const key = `${tier}|${lang}|${text}`;
    let url = this.cache.get(key);
    if (!url) {
      const res = await fetch("/api/voice/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: lang, tier }),
      }).catch(() => null);
      if (!res || !res.ok) { this.failed.add(tier); return false; }
      this.lastEngine = res.headers.get("X-TTS-Engine") || tier;
      url = URL.createObjectURL(await res.blob());
      if (text.length < 160) this.cache.set(key, url);
    }
    if (gen !== this.generation) return true;
    const el = new Audio(url);
    this.audio = el;
    return new Promise<boolean>((resolve) => {
      el.onended = () => resolve(true);
      el.onerror = () => resolve(false);
      el.play().catch(() => resolve(false));
    });
  }

  browserVoice(lang: string): SpeechSynthesisVoice | undefined {
    const voices = window.speechSynthesis?.getVoices() ?? [];
    const norm = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
    return voices.find((v) => norm(v) === `${lang}-in`) ??
      voices.find((v) => norm(v).startsWith(`${lang}-`)) ??
      voices.find((v) => norm(v) === lang);
  }

  private speakBrowser(text: string, lang: string): Promise<boolean> {
    const voice = this.browserVoice(lang);
    if (!voice) return Promise.resolve(false);
    this.lastEngine = "browser";
    return new Promise<boolean>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.95;
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      window.speechSynthesis.speak(u);
    });
  }
}

// voices load lazily in Chrome
try { window.speechSynthesis?.getVoices(); } catch { /* unsupported */ }

export const speaker = new Speaker();
