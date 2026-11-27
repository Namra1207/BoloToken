// Entry screen: exactly two choices — Patient and Staff. Animated hero, floating waves,
// 3D-tilt cards. Static shell (renders fully even with no backend).

import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, CalendarClock, LayoutDashboard, Mic, QrCode, Radio, Stethoscope } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { LANGUAGES } from "@/i18n/languages";
import { useLang } from "@/i18n";

export default function Landing() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { t } = useLang();

  const tilt = reduce
    ? {}
    : {
        whileHover: { rotateX: 3, rotateY: -3, scale: 1.02, y: -4 },
        transition: { type: "spring" as const, stiffness: 220, damping: 18 },
      };

  return (
    <div className="hero-gradient relative min-h-svh overflow-hidden" data-testid="landing-page">
      {/* floating wave blobs */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="float-slow absolute -left-24 top-24 h-72 w-72 rounded-full bg-[#08AFA0]/15 blur-3xl" />
        <div className="float-slower absolute -right-20 top-1/3 h-80 w-80 rounded-full bg-[#123B78]/15 blur-3xl" />
        <div className="float-slow absolute bottom-10 left-1/3 h-64 w-64 rounded-full bg-[#08AD59]/10 blur-3xl" />
        {/* abstract sound-wave lines */}
        <svg className="absolute bottom-0 left-0 h-40 w-full opacity-40" viewBox="0 0 1440 160" preserveAspectRatio="none" aria-hidden>
          <motion.path
            d="M0,80 C120,20 240,140 360,80 C480,20 600,140 720,80 C840,20 960,140 1080,80 C1200,20 1320,140 1440,80"
            fill="none" stroke="#08AFA0" strokeWidth="2" opacity="0.5"
            animate={reduce ? {} : { x: [0, -60, 0] }}
            transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.path
            d="M0,100 C180,40 300,160 480,100 C660,40 780,160 960,100 C1140,40 1260,160 1440,100"
            fill="none" stroke="#123B78" strokeWidth="1.5" opacity="0.3"
            animate={reduce ? {} : { x: [0, 60, 0] }}
            transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
          />
        </svg>
      </div>

      <div className="relative mx-auto flex min-h-svh max-w-5xl flex-col items-center px-5 py-10 sm:py-14">
        <motion.div
          initial={{ opacity: 0, y: -18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <Logo size={56} />
        </motion.div>

        <motion.div
          className="mt-6 flex flex-wrap items-center justify-center gap-1.5"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35, duration: 0.7 }}
        >
          {LANGUAGES.slice(0, 10).map((l) => (
            <span key={l.code} className="script-native rounded-full border border-[#D9ECFB] bg-white/70 px-2.5 py-0.5 text-xs text-[#092957]">
              {l.native}
            </span>
          ))}
          <span className="rounded-full bg-[#123B78] px-2.5 py-0.5 text-xs font-semibold text-white">+{LANGUAGES.length - 10}</span>
        </motion.div>

        <motion.h1
          className="mt-6 text-center font-heading text-4xl font-bold tracking-tight text-[#092957] sm:text-5xl"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.6 }}
        >
          {t("choosePath")}
        </motion.h1>

        <div className="mt-10 grid w-full gap-6 sm:grid-cols-2">
          {/* PATIENT card */}
          <motion.button
            type="button"
            data-testid="patient-portal-card"
            onClick={() => navigate("/book")}
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            style={{ transformStyle: "preserve-3d", perspective: 900 }}
            {...tilt}
            className="group relative overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white p-8 text-left shadow-sm transition-shadow hover:border-[#08AFA0] hover:shadow-xl"
          >
            <span className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#08AFA0]/10 blur-2xl transition-all group-hover:bg-[#08AFA0]/20" />
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#08AFA0] to-[#08AD59] text-white shadow-lg">
              <Mic className="h-7 w-7" strokeWidth={2} />
            </span>
            <h2 className="mt-5 font-heading text-2xl font-bold text-[#092957]">{t("patientTitle")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#505F79]">{t("patientSub")}</p>
            <ul className="mt-5 space-y-2 text-sm text-[#172B4D]">
              <li className="flex items-center gap-2"><Radio className="h-4 w-4 text-[#08AFA0]" /> Voice-first booking in {LANGUAGES.length} languages</li>
              <li className="flex items-center gap-2"><QrCode className="h-4 w-4 text-[#08AFA0]" /> Digital token with QR code</li>
              <li className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-[#08AFA0]" /> Live queue position &amp; reminders</li>
            </ul>
            <span className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#08AFA0] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all group-hover:bg-[#07998B]">
              {t("patientTitle")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </motion.button>

          {/* STAFF card */}
          <motion.button
            type="button"
            data-testid="staff-portal-card"
            onClick={() => navigate("/staff")}
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.55, duration: 0.6 }}
            style={{ transformStyle: "preserve-3d", perspective: 900 }}
            {...tilt}
            className="group relative overflow-hidden rounded-3xl border border-[#123B78] bg-[#092957] p-8 text-left text-white shadow-lg transition-shadow hover:border-[#08AFA0] hover:shadow-2xl"
          >
            <span className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#08AFA0]/20 blur-2xl" />
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-[#7CF5E5] ring-1 ring-white/20">
              <Stethoscope className="h-7 w-7" strokeWidth={2} />
            </span>
            <h2 className="mt-5 font-heading text-2xl font-bold">{t("staffTitle")}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#B3D1F2]">{t("staffSub")}</p>
            <div className="mt-5 space-y-2 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
              <div className="flex items-center justify-between text-xs text-[#B3D1F2]">
                <span>Live queue</span><span className="flex gap-1"><i className="h-1.5 w-1.5 rounded-full bg-[#08AD59]" /><i className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" /><i className="h-1.5 w-1.5 rounded-full bg-[#E5484D]" /></span>
              </div>
              <div className="space-y-1.5">
                {["M-1", "M-2", "M-3"].map((tok, i) => (
                  <div key={tok} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-xs">
                    <span className="font-mono text-[#7CF5E5]">{tok}</span>
                    <span className="h-1.5 flex-1 mx-3 rounded-full bg-white/10"><i className="block h-full rounded-full bg-[#08AFA0]" style={{ width: `${70 - i * 18}%` }} /></span>
                    <LayoutDashboard className="h-3.5 w-3.5 text-white/40" />
                  </div>
                ))}
              </div>
            </div>
            <span className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#092957] transition-all group-hover:bg-[#EDF5FD]">
              {t("staffTitle")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </motion.button>
        </div>

        <a href="/track" data-testid="track-link" className="mt-8 text-sm font-medium text-[#123B78] underline-offset-4 hover:underline">
          {t("trackTitle")} →
        </a>
      </div>
    </div>
  );
}
