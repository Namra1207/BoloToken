// Waiting-room TV display (/tv). Big "now serving" board per doctor; every newly called token
// is announced aloud in that patient's language, then (optionally) in English.
// Shows tokens only — never names or phone numbers.

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { Megaphone, PauseCircle, Volume2, VolumeX } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import type { DisplayOut } from "@/lib/types";
import { extraTranslations } from "@/i18n/extra";
import { translations } from "@/i18n/translations";
import { findLanguage } from "@/i18n/languages";
import { speaker } from "@/voice/tts";

function phrase(lang: string, overrides: Record<string, Record<string, string>> | undefined): string | null {
  return overrides?.[lang]?.tvCall ?? translations[lang]?.tvCall ?? extraTranslations[lang]?.tvCall ?? null;
}

export default function TvDisplay() {
  const [sound, setSound] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const seen = useRef<Set<string> | null>(null);
  const { data } = useQuery({ queryKey: ["tv-display"], queryFn: () => apiGet<DisplayOut>("/display"), refetchInterval: 3000 });
  const { data: overrides } = useQuery({
    queryKey: ["i18n-overrides"], queryFn: () => apiGet<Record<string, Record<string, string>>>("/i18n/overrides"), staleTime: 60_000,
  });

  useEffect(() => { const id = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(id); }, []);

  useEffect(() => {
    if (!data) return;
    const calls = data.doctors.flatMap((d) => (d.now_serving ? [d.now_serving] : []));
    const keys = calls.map((c) => `${c.token_label}|${c.called_at}`);
    if (seen.current === null) { seen.current = new Set(keys); return; } // don't re-announce on load
    for (const c of calls) {
      const k = `${c.token_label}|${c.called_at}`;
      if (seen.current.has(k)) continue;
      seen.current.add(k);
      setFlash(c.token_label);
      window.setTimeout(() => setFlash(null), 6000);
      if (!sound) continue;
      const native = phrase(c.language, overrides);
      const english = (phrase("en", overrides) ?? "Token {token}, please go to {doctor}.");
      const fill = (s: string) => s.replace("{token}", c.token_label.split("").join(" ")).replace("{doctor}", c.doctor_name);
      for (let i = 0; i < data.repeat; i++) {
        if (native && c.language !== "en") void speaker.announce(fill(native), c.language);
        if (data.announce_english || !native || c.language === "en") void speaker.announce(fill(english), "en");
      }
    }
  }, [data, sound, overrides]);

  return (
    <div className="min-h-svh bg-[#061A3A] text-white" data-testid="tv-display-page">
      <header className="flex items-center justify-between border-b border-white/10 px-8 py-5">
        <div className="flex items-center gap-4">
          <span className="rounded-2xl bg-white p-1.5"><Logo size={40} /></span>
          <div>
            <p className="font-heading text-2xl font-bold" data-testid="tv-clinic-name">{data?.clinic_name ?? "BoloToken"}</p>
            <p className="text-sm text-white/60">Now serving · आपकी बारी · તમારો વારો</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <p className="font-mono text-3xl tabular-nums" data-testid="tv-clock">{clock.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p>
          <Button data-testid="tv-sound-toggle" onClick={() => { setSound(!sound); if (!sound) void speaker.announce("Announcements on.", "en"); }}
            className={sound ? "bg-[#08AFA0] hover:bg-[#07998B]" : "bg-white/10 hover:bg-white/20"}>
            {sound ? <Volume2 className="me-2 h-4 w-4" /> : <VolumeX className="me-2 h-4 w-4" />}{sound ? "Announcements on" : "Enable announcements"}
          </Button>
        </div>
      </header>

      <main className="grid gap-6 p-8 md:grid-cols-2 xl:grid-cols-3">
        {!data && [0, 1, 2].map((i) => <div key={i} className="h-72 animate-pulse rounded-3xl bg-white/5" />)}
        {data?.doctors.map((d) => {
          const lang = d.now_serving ? findLanguage(d.now_serving.language) : undefined;
          const hot = flash !== null && d.now_serving?.token_label === flash;
          return (
            <motion.section key={d.doctor_id} layout data-testid={`tv-doctor-${d.doctor_id}`}
              animate={hot ? { scale: [1, 1.03, 1], boxShadow: ["0 0 0 0 rgba(8,175,160,0)", "0 0 0 12px rgba(8,175,160,0.35)", "0 0 0 0 rgba(8,175,160,0)"] } : {}}
              transition={{ duration: 1.2, repeat: hot ? 4 : 0 }}
              className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#0B2A5B] to-[#0A3B5E] p-6">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-heading text-xl font-semibold">{d.doctor_name}</p>
                  <p className="text-sm text-white/60">{d.specialization}</p>
                </div>
                {d.paused && <span className="flex items-center gap-1 rounded-full bg-[#F59E0B]/20 px-3 py-1 text-xs text-[#FCD34D]"><PauseCircle className="h-3.5 w-3.5" /> Paused</span>}
              </div>
              <div className="mt-6">
                <p className="text-xs uppercase tracking-[0.2em] text-[#5EEAD4]">Now serving</p>
                <AnimatePresence mode="popLayout">
                  <motion.p key={d.now_serving?.token_label ?? "none"} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -30 }}
                    className="font-mono text-7xl font-bold tracking-tight" data-testid={`tv-now-serving-${d.doctor_id}`}>
                    {d.now_serving?.token_label ?? "—"}
                  </motion.p>
                </AnimatePresence>
                {d.now_serving && <p className="mt-1 flex items-center gap-1 text-sm text-white/60"><Megaphone className="h-3.5 w-3.5" /> {d.now_serving.status === "called" ? "Please proceed" : "In consultation"} · <span className="script-native">{lang?.native}</span></p>}
              </div>
              <div className="mt-6 border-t border-white/10 pt-4">
                <p className="text-xs uppercase tracking-[0.2em] text-white/50">Up next · {d.waiting} waiting</p>
                <div className="mt-2 flex flex-wrap gap-2" data-testid={`tv-up-next-${d.doctor_id}`}>
                  {d.up_next.length ? d.up_next.map((t) => <span key={t} className="rounded-xl bg-white/10 px-3 py-1.5 font-mono text-xl">{t}</span>)
                    : <span className="text-sm text-white/40">No one waiting</span>}
                </div>
              </div>
            </motion.section>
          );
        })}
      </main>

      {data?.ticker && (
        <footer className="fixed inset-x-0 bottom-0 overflow-hidden border-t border-white/10 bg-[#08AFA0] py-3">
          <p className="tv-ticker whitespace-nowrap font-medium" data-testid="tv-ticker">{data.ticker}</p>
        </footer>
      )}
    </div>
  );
}
