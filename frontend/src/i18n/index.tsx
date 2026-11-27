// Language provider: selected language applies to text, assistant replies, ASR, TTS,
// notifications and RTL layout. Persisted per patient (returning patients keep it).

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LANGUAGES, findLanguage, RECENT_KEY, type Language } from "./languages";
import { translations } from "./translations";

const LANG_KEY = "bolotoken.language";

interface I18nValue {
  lang: Language;
  setLang: (code: string) => void;
  resetLang: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  dir: "ltr" | "rtl";
  recent: string[];
}

const I18nContext = createContext<I18nValue | null>(null);

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((c) => typeof c === "string").slice(0, 4) : ["en", "hi", "gu"];
  } catch {
    return ["en", "hi", "gu"];
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [code, setCode] = useState<string>(() => localStorage.getItem(LANG_KEY) || "");
  const [recent, setRecent] = useState<string[]>(readRecent);

  const lang = findLanguage(code) ?? LANGUAGES[0]; // default English

  const setLang = useCallback((next: string) => {
    localStorage.setItem(LANG_KEY, next);
    setCode(next);
    setRecent((prev) => {
      const merged = [next, ...prev.filter((c) => c !== next)].slice(0, 4);
      localStorage.setItem(RECENT_KEY, JSON.stringify(merged));
      return merged;
    });
  }, []);

  const resetLang = useCallback(() => {
    localStorage.removeItem(LANG_KEY);
    setCode("");
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => {
      let s = (translations[lang.code] && translations[lang.code][key])
        ?? translations.en[key] ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
      }
      return s;
    },
    [lang],
  );

  useEffect(() => {
    document.documentElement.lang = lang.bcp47.split("-")[0];
  }, [lang]);

  const value = useMemo<I18nValue>(
    () => ({ lang, setLang, resetLang, t, dir: lang.rtl ? "rtl" : "ltr", recent }),
    [lang, setLang, resetLang, t, recent],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useLang(): I18nValue {
  const v = useContext(I18nContext);
  if (!v) throw new Error("useLang outside LanguageProvider");
  return v;
}
