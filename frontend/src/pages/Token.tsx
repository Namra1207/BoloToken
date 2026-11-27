// Digital token: animated reveal, QR, print/PDF/share/calendar, live position (polled
// every 4s), turn-near browser notifications, cancellation and feedback.

import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Bell, CalendarPlus, Clock, Download, PauseCircle, Printer, Share2, Star, Users, XCircle } from "lucide-react";
import { Logo } from "@/components/Logo";
import { StatusBadge } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLang } from "@/i18n";
import { apiGet, apiPost } from "@/lib/api";
import { googleCalendarUrl, icsFor, num, timeLabel, waitLabel } from "@/lib/format";
import type { Appointment, LiveStatus } from "@/lib/types";

const ACTIVE = ["waiting", "called", "in_consultation"];

export default function Token() {
  const { id = "" } = useParams();
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rated, setRated] = useState(0);
  const notified = useRef<string>("");

  const appt = useQuery({ queryKey: ["appt", id], queryFn: () => apiGet<Appointment>(`/appointments/${id}`), retry: 1 });
  const live = useQuery({
    queryKey: ["live", id],
    queryFn: () => apiGet<LiveStatus>(`/appointments/${id}/live`),
    refetchInterval: 4000,
    retry: 1,
  });

  const cancel = useMutation({
    mutationFn: () => apiPost(`/appointments/${id}/cancel`),
    onSuccess: () => { setCancelOpen(false); toast.success(t("cancelledNote")); void qc.invalidateQueries({ queryKey: ["live", id] }); },
    onError: () => toast.error(t("errorGeneric")),
  });
  const feedback = useMutation({
    mutationFn: (rating: number) => apiPost(`/appointments/${id}/feedback`, { rating, wait_ok: rating >= 4, comment: "" }),
    onSuccess: () => toast.success(t("feedbackThanks")),
  });

  const L = live.data;
  const status = L?.status ?? appt.data?.status ?? "waiting";

  // turn-near notifications (only fired once per state)
  useEffect(() => {
    if (!L) return;
    const key = L.status === "called" ? "called" : L.ahead <= 1 && L.status === "waiting" ? "near" : "";
    if (!key || notified.current === key) return;
    notified.current = key;
    const msg = key === "called" ? t("statusCalled") : t("notifyOn");
    toast.success(`${L.token_label}: ${msg}`);
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(`BoloToken ${L.token_label}`, { body: msg });
    }
    navigator.vibrate?.([200, 100, 200]);
  }, [L, t]);

  const enableNotify = async () => {
    if (!("Notification" in window)) { toast.error("Notifications are not supported on this browser"); return; }
    const p = await Notification.requestPermission();
    toast[p === "granted" ? "success" : "error"](p === "granted" ? t("notifyOn") : "Notifications blocked");
  };

  const share = async () => {
    const url = window.location.href;
    if (navigator.share) { try { await navigator.share({ title: `BoloToken ${appt.data?.token_label}`, url }); return; } catch { /* dismissed */ } }
    await navigator.clipboard.writeText(url);
    toast.success(t("linkCopied"));
  };

  const downloadIcs = () => {
    if (!appt.data) return;
    const blob = new Blob([icsFor(appt.data)], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bolotoken-${appt.data.token_label}.ics`;
    a.click();
  };

  if (appt.isError) {
    return (
      <div className="hero-gradient flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center" data-testid="token-page">
        <Logo />
        <p className="text-[#505F79]">{t("errorGeneric")}</p>
        <Link to="/track" className="font-medium text-[#123B78] underline">{t("trackTitle")}</Link>
      </div>
    );
  }

  const a = appt.data;
  const progress = L && L.total_active > 0 && L.position ? Math.max(6, 100 - ((L.position - 1) / L.total_active) * 100) : status === "completed" ? 100 : 6;

  return (
    <div className="hero-gradient min-h-svh px-4 py-6" data-testid="token-page">
      <div className="no-print mx-auto mb-6 flex max-w-5xl items-center justify-between">
        <Link to="/"><Logo size={40} /></Link>
        <Link to="/book" className="text-sm font-medium text-[#123B78] hover:underline" data-testid="book-another-link">+ New booking</Link>
      </div>

      <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1.1fr_1fr]">
        <motion.div
          className="print-token relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#092957] to-[#123B78] p-8 text-center text-white shadow-2xl"
          initial={reduce ? false : { scale: 0.85, opacity: 0, rotateY: 40 }}
          animate={{ scale: 1, opacity: 1, rotateY: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          style={{ perspective: 1000 }}
          data-testid="token-card"
        >
          {!reduce && [...Array(14)].map((_, i) => (
            <motion.span key={i} className="absolute h-2 w-2 rounded-full"
              style={{ left: `${(i * 37) % 100}%`, top: "40%", background: ["#08AFA0", "#08AD59", "#F59E0B", "#7CF5E5"][i % 4] }}
              initial={{ y: 0, opacity: 1 }} animate={{ y: [-10, -160 - (i % 5) * 20], opacity: [1, 0] }}
              transition={{ duration: 1.6, delay: 0.5 + i * 0.03 }} />
          ))}
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#B3D1F2]">{t("yourToken")}</p>
          <motion.p
            className="my-3 font-heading text-7xl font-black tracking-tight text-[#2EE6D3] drop-shadow-[0_4px_16px_rgba(8,175,160,0.5)] sm:text-8xl"
            initial={reduce ? false : { scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.35, type: "spring", stiffness: 260, damping: 14 }}
            data-testid="token-number"
          >
            {a?.token_label ?? "—"}
          </motion.p>
          <div className="flex justify-center"><StatusBadge status={status} /></div>
          <motion.div className="mx-auto mt-6 inline-block rounded-2xl bg-white p-3 shadow-inner"
            initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} data-testid="token-qr">
            <QRCodeSVG value={typeof window !== "undefined" ? window.location.href : id} size={132} fgColor="#092957" />
          </motion.div>
          <dl className="mt-6 grid grid-cols-2 gap-3 text-left text-sm">
            <div><dt className="text-[#B3D1F2]">{t("reviewName")}</dt><dd className="font-semibold" data-testid="token-patient-name">{a?.patient_name}</dd></div>
            <div><dt className="text-[#B3D1F2]">{t("doctorLabel")}</dt><dd className="font-semibold" data-testid="token-doctor-name">{a?.doctor_name}</dd></div>
            <div><dt className="text-[#B3D1F2]">{t("bookedAt")}</dt><dd>{timeLabel(a?.booked_at, lang.code)}</dd></div>
            <div><dt className="text-[#B3D1F2]">{t("reviewPhone")}</dt><dd className="font-mono">{a?.phone_masked}</dd></div>
            <div className="col-span-2"><dt className="text-[#B3D1F2]">{t("clinicLabel")}</dt><dd>BoloToken Family Clinic</dd></div>
          </dl>
        </motion.div>

        <div className="space-y-4">
          <div className="rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-sm" data-testid="live-queue-panel">
            <div className="flex items-center justify-between">
              <p className="font-heading font-semibold text-[#092957]">Live queue</p>
              <span className="flex items-center gap-1.5 text-xs text-[#08AD59]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#08AD59]" /> live</span>
            </div>
            {L?.paused && <p className="mt-3 flex items-center gap-2 rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]" data-testid="queue-paused-note"><PauseCircle className="h-4 w-4" />{t("queuePausedNote")}</p>}
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-[#EDF5FD] p-3">
                <p className="text-[11px] uppercase tracking-wider text-[#505F79]">{t("nowServing")}</p>
                <p className="font-heading text-xl font-bold text-[#123B78]" data-testid="now-serving">{L?.now_serving ?? "—"}</p>
              </div>
              <div className="rounded-2xl bg-[#E6FFFA] p-3">
                <p className="text-[11px] uppercase tracking-wider text-[#505F79]">{t("queuePosition")}</p>
                <motion.p key={L?.position ?? 0} initial={{ scale: 1.4, color: "#08AD59" }} animate={{ scale: 1, color: "#067A70" }}
                  className="font-heading text-xl font-bold" data-testid="queue-position">{L?.position ? num(L.position, lang.code) : "—"}</motion.p>
              </div>
              <div className="rounded-2xl bg-[#F6F8FA] p-3">
                <p className="text-[11px] uppercase tracking-wider text-[#505F79]">{t("estWait")}</p>
                <p className="font-heading text-xl font-bold text-[#092957]" data-testid="est-wait">{ACTIVE.includes(status) ? waitLabel(L?.est_wait_mins ?? null, lang.code) : "—"}</p>
              </div>
            </div>
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-[#EDF2F7]">
              <motion.div className="h-full rounded-full bg-gradient-to-r from-[#08AFA0] to-[#08AD59]" animate={{ width: `${progress}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-[#505F79]" data-testid="ahead-count"><Users className="h-4 w-4" />{t("aheadOfYou", { n: num(L?.ahead ?? 0, lang.code) })}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-[#718096]"><Clock className="h-3.5 w-3.5" />{t("estimateNote")}</p>
          </div>

          <div className="no-print grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Button variant="outline" data-testid="print-token-button" onClick={() => window.print()}><Printer className="me-1.5 h-4 w-4" />{t("printToken")}</Button>
            <Button variant="outline" data-testid="download-token-button" onClick={() => window.print()} title="Choose 'Save as PDF' in the print dialog"><Download className="me-1.5 h-4 w-4" />{t("downloadToken")}</Button>
            <Button variant="outline" data-testid="share-token-button" onClick={() => void share()}><Share2 className="me-1.5 h-4 w-4" />{t("shareToken")}</Button>
            <Button variant="outline" data-testid="calendar-ics-button" onClick={downloadIcs}><CalendarPlus className="me-1.5 h-4 w-4" />.ics</Button>
            {a && <a className="inline-flex items-center justify-center rounded-lg border px-3 text-sm" href={googleCalendarUrl(a)} target="_blank" rel="noreferrer" data-testid="calendar-google-link">{t("addToCalendar")}</a>}
            <Button variant="outline" data-testid="enable-notifications-button" onClick={() => void enableNotify()}><Bell className="me-1.5 h-4 w-4" />{t("allowNotifications")}</Button>
          </div>

          {ACTIVE.includes(status) && status !== "in_consultation" && (
            <Button variant="ghost" className="no-print w-full text-[#E5484D]" data-testid="cancel-token-button" onClick={() => setCancelOpen(true)}>
              <XCircle className="me-1.5 h-4 w-4" />{t("cancelBooking")}
            </Button>
          )}

          {status === "completed" && (
            <div className="no-print rounded-3xl border border-[#E2E8F0] bg-white p-5" data-testid="feedback-panel">
              <p className="font-medium text-[#092957]">{t("feedbackQ")}</p>
              <div className="mt-2 flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} aria-label={`${n} stars`} data-testid={`feedback-star-${n}`} disabled={feedback.isSuccess}
                    onClick={() => { setRated(n); feedback.mutate(n); }}>
                    <Star className={n <= rated ? "h-7 w-7 fill-[#F59E0B] text-[#F59E0B]" : "h-7 w-7 text-[#CBD5E1]"} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent data-testid="cancel-token-dialog">
          <DialogHeader>
            <DialogTitle>{t("cancelTitle")}</DialogTitle>
            <DialogDescription>{t("cancelBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)} data-testid="keep-token-button">{t("keepToken")}</Button>
            <Button className="bg-[#E5484D] hover:bg-[#C93B40]" onClick={() => cancel.mutate()} disabled={cancel.isPending} data-testid="confirm-cancel-token-button">{t("yesCancel")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
