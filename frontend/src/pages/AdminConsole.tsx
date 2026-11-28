// Admin console: dashboard, all queues, doctor management, voice AI analytics, clinic
// settings, audit/login history, CSV reports. Every call is server-gated to role=admin.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, CalendarCheck, CheckCircle2, Clock, FileDown, Hourglass, Mic, Pencil, Plus, Stethoscope, Trash2, Users, XCircle } from "lucide-react";
import { MasterControls } from "@/components/admin/MasterControls";
import { DEFAULT_FAVICON } from "@/components/FaviconSync";
import { TranslationReview } from "@/components/admin/TranslationReview";
import { VoiceLab } from "@/components/admin/VoiceLab";
import type { VoiceStatus } from "@/voice/asr";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StaffShell } from "@/components/StaffShell";
import { QueuePanel } from "@/components/QueuePanel";
import { StatCard, EmptyState } from "@/components/bits";
import { ChartCard, HourlyChart, TrendChart } from "@/components/charts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, apiGet, apiPost, apiPut, apiDelete } from "@/lib/api";
import { LANGUAGES } from "@/i18n/languages";
import type { AdminStats, AuditEntry, ClinicSettings, DoctorAdminOut, DoctorCreate, FooterImage, FooterLink, MasterResult, VoiceAnalytics } from "@/lib/types";

const errMsg = (e: unknown) => (e instanceof ApiError && e.body && typeof e.body === "object" && "detail" in e.body ? String((e.body as { detail: unknown }).detail) : "Request failed");

const EMPTY_DOCTOR: DoctorCreate = {
  name: "", username: "", password: "", specialization: "General Physician", languages: ["en", "hi"],
  avg_consult_mins: 12, start_time: "09:00", end_time: "13:00", weekdays: [0, 1, 2, 3, 4, 5], about: "", name_variants: [],
};

function Dashboard() {
  const { data: cfg } = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<ClinicSettings>("/admin/settings") });
  const { data: s } = useQuery({ queryKey: ["admin-stats"], queryFn: () => apiGet<AdminStats>("/admin/stats"),
    refetchInterval: Math.max(3, cfg?.dashboard_refresh_secs ?? 8) * 1000 });
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total appointments" value={s?.today.total ?? 0} icon={CalendarCheck} testId="admin-stat-total" />
        <StatCard label="Patients waiting" value={s?.today.waiting_now ?? 0} icon={Hourglass} tone="amber" delay={0.05} testId="admin-stat-waiting" />
        <StatCard label="Doctors active" value={s?.doctors_active ?? 0} icon={Stethoscope} tone="teal" delay={0.1} testId="admin-stat-doctors" />
        <StatCard label="Completed" value={s?.today.completed ?? 0} icon={CheckCircle2} tone="green" delay={0.15} testId="admin-stat-completed" />
        <StatCard label="Cancelled" value={s?.today.cancelled ?? 0} icon={XCircle} delay={0.2} />
        <StatCard label="No-shows" value={s?.today.no_show ?? 0} icon={Ban} tone="amber" delay={0.25} />
        <StatCard label="Avg wait (min)" value={s?.today.avg_wait_mins ?? 0} icon={Clock} tone="teal" delay={0.3} />
        <StatCard label="Avg consult (min)" value={s?.today.avg_consult_mins ?? 0} icon={Users} tone="green" delay={0.35} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Weekly appointments" testId="admin-trend-chart">{s && <TrendChart data={s.trend} />}</ChartCard>
        <ChartCard title="Peak hours today" testId="admin-hourly-chart">{s && <HourlyChart data={s.hourly} />}</ChartCard>
      </div>
      <ChartCard title="Queue performance by doctor (today)" testId="admin-doctor-chart">
        {s && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={s.per_doctor}>
              <CartesianGrid stroke="#EDF2F7" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} width={28} tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} />
              <Tooltip />
              <Bar dataKey="waiting" name="Waiting" fill="#F59E0B" radius={[6, 6, 0, 0]} />
              <Bar dataKey="completed" name="Completed" fill="#08AD59" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
    </div>
  );
}

function Queues({ doctors }: { doctors: DoctorAdminOut[] }) {
  const active = doctors.filter((d) => d.active);
  const [id, setId] = useState("");
  useEffect(() => { if (!id && active[0]) setId(active[0].id); }, [active, id]);
  const names = Object.fromEntries(active.map((d) => [d.id, d.name]));
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Label>Doctor queue</Label>
        <Select value={id} onValueChange={(v: string) => setId(v)}>
          <SelectTrigger className="w-72" data-testid="admin-queue-doctor-select"><SelectValue>{(v) => names[v as string] ?? "Select doctor"}</SelectValue></SelectTrigger>
          <SelectContent>{active.map((d) => <SelectItem key={d.id} value={d.id} data-testid={`admin-queue-option-${d.username}`}>{d.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {id ? <QueuePanel key={id} doctorId={id} /> : <EmptyState icon={Users} title="No active doctors" />}
    </div>
  );
}

function Doctors({ doctors }: { doctors: DoctorAdminOut[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<DoctorCreate>(EMPTY_DOCTOR);
  const [variants, setVariants] = useState("");
  const [resetFor, setResetFor] = useState<DoctorAdminOut | null>(null);
  const [editing, setEditing] = useState<DoctorAdminOut | null>(null);
  const [deleting, setDeleting] = useState<DoctorAdminOut | null>(null);
  const [newPw, setNewPw] = useState("");
  const done = () => { void qc.invalidateQueries({ queryKey: ["admin-doctors"] }); void qc.invalidateQueries({ queryKey: ["doctors"] }); };

  const create = useMutation({
    mutationFn: () => apiPost<DoctorAdminOut>("/admin/doctors", { ...form, name_variants: variants.split(",").map((v) => v.trim()).filter(Boolean) }),
    onSuccess: (d) => { toast.success(`${d.name} created — login: ${d.username}`); setOpen(false); setForm(EMPTY_DOCTOR); setVariants(""); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const toggle = useMutation({
    mutationFn: (d: DoctorAdminOut) => (d.active ? apiDelete(`/admin/doctors/${d.id}`) : apiPut(`/admin/doctors/${d.id}`, { active: true })),
    onSuccess: () => { toast.success("Doctor updated"); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const saveEdit = useMutation({
    mutationFn: (d: DoctorAdminOut) => apiPut<DoctorAdminOut>(`/admin/doctors/${d.id}`, {
      name: d.name, specialization: d.specialization, avg_consult_mins: d.avg_consult_mins, start_time: d.start_time,
      end_time: d.end_time, about: d.about, name_variants: d.name_variants, languages: d.languages }),
    onSuccess: (d) => { toast.success(`${d.name} saved`); setEditing(null); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (d: DoctorAdminOut) => apiDelete<MasterResult>(`/admin/doctors/${d.id}/permanent?confirm=true`),
    onSuccess: () => { toast.success("Doctor profile deleted"); setDeleting(null); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const reset = useMutation({
    mutationFn: () => apiPost(`/admin/doctors/${resetFor?.id}/reset-password`, { new_password: newPw }),
    onSuccess: () => { toast.success("Password reset"); setResetFor(null); setNewPw(""); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const field = (k: keyof DoctorCreate, label: string, type = "text") => (
    <div className="space-y-1">
      <Label htmlFor={`doc-${k}`}>{label}</Label>
      <Input id={`doc-${k}`} type={type} data-testid={`doctor-form-${k}`} value={String(form[k])}
        onChange={(e) => setForm({ ...form, [k]: type === "number" ? Number(e.target.value) : e.target.value })} />
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <p className="text-sm text-[#505F79]">Create doctor logins here — doctors sign in on the same staff screen.</p>
        <Button data-testid="add-doctor-button" onClick={() => setOpen(true)} className="bg-[#08AFA0] hover:bg-[#07998B]"><Plus className="me-1 h-4 w-4" /> Add doctor</Button>
      </div>
      <div className="rounded-2xl border border-[#E2E8F0] bg-white">
        <Table>
          <TableHeader><TableRow><TableHead>Doctor</TableHead><TableHead>Specialization</TableHead><TableHead>Username</TableHead><TableHead>Hours</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {doctors.map((d) => (
              <TableRow key={d.id} data-testid={`admin-doctor-row-${d.username}`}>
                <TableCell className="font-medium">{d.name}</TableCell>
                <TableCell>{d.specialization}</TableCell>
                <TableCell className="font-mono text-sm">{d.username}</TableCell>
                <TableCell>{d.start_time}–{d.end_time}</TableCell>
                <TableCell>{d.active ? <Badge className="bg-[#D1FAE5] text-[#065F46]">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                <TableCell className="space-x-2 text-right">
                  <Button size="sm" variant="outline" data-testid={`edit-doctor-${d.username}`} onClick={() => setEditing({ ...d })}><Pencil className="me-1 h-3.5 w-3.5" />Edit</Button>
                  <Button size="sm" variant="outline" data-testid={`reset-password-${d.username}`} onClick={() => setResetFor(d)}>Reset password</Button>
                  <Button size="sm" variant="outline" data-testid={`toggle-doctor-${d.username}`} onClick={() => toggle.mutate(d)}>{d.active ? "Deactivate" : "Activate"}</Button>
                  <Button size="sm" variant="outline" data-testid={`delete-doctor-${d.username}`} onClick={() => setDeleting(d)} className="border-[#FCA5A5] text-[#B91C1C] hover:bg-[#FEE2E2]"><Trash2 className="h-3.5 w-3.5" /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" data-testid="add-doctor-dialog">
          <DialogHeader><DialogTitle>Add doctor</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {field("name", "Full name (e.g. Dr. Neha Rao)")}
            {field("specialization", "Specialization")}
            {field("username", "Login username")}
            {field("password", "Initial password", "password")}
            {field("start_time", "Start (HH:MM)")}
            {field("end_time", "End (HH:MM)")}
            {field("avg_consult_mins", "Avg consult (min)", "number")}
            <div className="space-y-1">
              <Label htmlFor="doc-variants">Spoken name variants</Label>
              <Input id="doc-variants" data-testid="doctor-form-variants" value={variants} onChange={(e) => setVariants(e.target.value)} placeholder="rao, राव, રાવ" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button data-testid="save-doctor-button" disabled={create.isPending} onClick={() => create.mutate()} className="bg-[#123B78]">Create doctor</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg" data-testid="edit-doctor-dialog">
          <DialogHeader><DialogTitle>Edit doctor profile</DialogTitle></DialogHeader>
          {editing && (
            <div className="grid grid-cols-2 gap-3">
              {([["name", "Full name"], ["specialization", "Specialization"], ["start_time", "Start (HH:MM)"], ["end_time", "End (HH:MM)"], ["avg_consult_mins", "Avg consult (min)"], ["about", "About"]] as const).map(([k, label]) => (
                <div key={k} className="space-y-1">
                  <Label htmlFor={`edit-${k}`}>{label}</Label>
                  <Input id={`edit-${k}`} data-testid={`edit-doctor-${k}`} value={String(editing[k])} type={k === "avg_consult_mins" ? "number" : "text"}
                    onChange={(e) => setEditing({ ...editing, [k]: k === "avg_consult_mins" ? Number(e.target.value) : e.target.value })} />
                </div>
              ))}
              <div className="col-span-2 space-y-1">
                <Label htmlFor="edit-variants">Spoken name variants (comma separated)</Label>
                <Input id="edit-variants" data-testid="edit-doctor-variants" value={editing.name_variants.join(", ")}
                  onChange={(e) => setEditing({ ...editing, name_variants: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) })} />
              </div>
            </div>
          )}
          <DialogFooter><Button data-testid="save-edit-doctor-button" disabled={saveEdit.isPending} onClick={() => editing && saveEdit.mutate(editing)} className="bg-[#123B78]">Save changes</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent data-testid="delete-doctor-dialog">
          <DialogHeader><DialogTitle>Delete {deleting?.name} permanently?</DialogTitle></DialogHeader>
          <p className="text-sm text-[#505F79]">Removes the profile and login. Their waiting tokens today are cancelled; past records keep the name for reports. Use “Deactivate” instead to keep the account.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Keep</Button>
            <Button data-testid="confirm-delete-doctor-button" disabled={remove.isPending} onClick={() => deleting && remove.mutate(deleting)} className="bg-[#E5484D] hover:bg-[#C93C40]">Delete permanently</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(resetFor)} onOpenChange={(o) => !o && setResetFor(null)}>
        <DialogContent data-testid="reset-password-dialog">
          <DialogHeader><DialogTitle>Reset password — {resetFor?.name}</DialogTitle></DialogHeader>
          <Input type="password" data-testid="reset-password-input" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="New password (min 4 chars)" />
          <DialogFooter><Button data-testid="confirm-reset-password-button" onClick={() => reset.mutate()} className="bg-[#123B78]">Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VoiceAI() {
  const { data: v } = useQuery({ queryKey: ["voice-analytics"], queryFn: () => apiGet<VoiceAnalytics>("/admin/voice-analytics") });
  const { data: st } = useQuery({ queryKey: ["voice-status"], queryFn: () => apiGet<VoiceStatus>("/voice/status") });
  const recheck = useMutation({ mutationFn: () => apiPost<VoiceStatus>("/voice/recheck"), onSuccess: () => { toast.success("Voice engines re-checked"); } });
  const eng = (id: string) => st?.stt_engines.find((e) => e.id === id)?.available ?? false;
  const browserAsr = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  const name = (c: string) => LANGUAGES.find((l) => l.code === c)?.name ?? c;
  return (
    <div className="space-y-5">
      <div className="flex justify-end"><Button size="sm" variant="outline" data-testid="voice-recheck-button" onClick={() => recheck.mutate()}>Re-check engines</Button></div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="engine-status-panel">
        {[
          ["Cloud STT — OpenAI Whisper (default)", eng("openai_whisper"), "Primary recognition with automatic fallback; audio never stored"],
          ["Local STT — faster-whisper CPU", eng("local_whisper"), "Free & offline on this server (base model, INT8)"],
          ["ElevenLabs (Scribe + natural voices)", eng("elevenlabs_scribe"), st?.elevenlabs_problem || `Natural voices: ${(st?.server_tts_languages ?? []).join(", ") || "—"}`],
          ["Basic TTS — OpenAI tts-1", (st?.basic_tts_languages.length ?? 0) > 0, "Intelligible, English-accented; used only when no native voice exists"],
          ["Browser speech recognition", browserAsr, "Optional engine; unreliable on Android"],
        ].map(([label, ok, note]) => (
          <div key={String(label)} className="rounded-2xl border border-[#E2E8F0] bg-white p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#092957]"><Mic className="h-4 w-4 text-[#08AFA0]" />{String(label)}</p>
            <Badge className={ok ? "mt-2 bg-[#D1FAE5] text-[#065F46]" : "mt-2 bg-[#FEE2E2] text-[#991B1B]"}>{ok ? "Available" : "Unavailable"}</Badge>
            <p className="mt-2 text-xs text-[#718096]">{String(note)}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Voice events logged" value={v?.total_sessions ?? 0} icon={Mic} testId="voice-total-sessions" />
        <StatCard label="Recognition success %" value={v?.asr_success_rate ?? 0} icon={CheckCircle2} tone="green" />
        <StatCard label="Booking completion %" value={v?.booking_completion_rate ?? 0} icon={CalendarCheck} tone="teal" />
        <StatCard label="Avg duration (s)" value={Math.round((v?.avg_duration_ms ?? 0) / 1000)} icon={Clock} tone="amber" />
      </div>
      <p className="text-xs text-[#718096]">All figures come from real voice sessions recorded by this clinic — nothing is pre-filled. Accuracy/WER need native-speaker test sets; see README.</p>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Language usage">
          {v && v.by_language.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={v.by_language.map((l) => ({ ...l, name: name(l.language) }))}>
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} width={28} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip /><Bar dataKey="count" fill="#123B78" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : <EmptyState icon={Mic} title="No voice data yet" />}
        </ChartCard>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5" data-testid="voice-failures">
          <p className="mb-3 font-heading text-sm font-semibold text-[#092957]">Recognition errors &amp; misunderstood inputs</p>
          {v?.failures.length ? v.failures.map((f) => (
            <div key={f.reason} className="flex justify-between border-b border-[#EDF2F7] py-2 text-sm"><span>{f.reason}</span><b>{f.count}</b></div>
          )) : <p className="text-sm text-[#718096]">No failures recorded.</p>}
        </div>
      </div>
    </div>
  );
}

function Settings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<ClinicSettings>("/admin/settings") });
  const [form, setForm] = useState<ClinicSettings | null>(null);
  useEffect(() => { if (data && !form) setForm(data); }, [data, form]);
  const save = useMutation({
    mutationFn: (body?: Partial<ClinicSettings>) => apiPut<ClinicSettings>("/admin/settings", body ?? form),
    onSuccess: (s) => { setForm(s); toast.success("Settings saved"); void qc.invalidateQueries({ queryKey: ["settings"] }); void qc.invalidateQueries({ queryKey: ["branding"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const pickLogo = (file: File | undefined, key: "logo_data" | "favicon_data" = "logo_data") => {
    if (!file) return;
    if (file.size > 500_000) { toast.error("Image is too large — keep it under 500 KB"); return; }
    const reader = new FileReader();
    reader.onload = () => save.mutate({ [key]: String(reader.result) });
    reader.readAsDataURL(file);
  };
  if (!form) return <div className="skeleton h-64 rounded-2xl" />;
  const f = (k: keyof ClinicSettings, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`set-${k}`}>{label}</Label>
      <Input id={`set-${k}`} data-testid={`settings-${k}`} value={String(form[k])}
        onChange={(e) => setForm({ ...form, [k]: typeof form[k] === "number" ? Number(e.target.value) : e.target.value })} />
    </div>
  );
  return (
    <div className="space-y-5">
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="flex items-center gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5" data-testid="logo-settings">
        <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
          {form.logo_data ? <img src={form.logo_data} alt="Clinic logo" className="h-full w-full object-contain" data-testid="logo-preview" /> : <span className="text-xs text-[#94A3B8]">Default</span>}
        </span>
        <div className="space-y-2">
          <p className="font-heading font-semibold text-[#092957]">Clinic logo</p>
          <p className="text-xs text-[#718096]">PNG, JPG, WEBP or SVG under 500 KB — shown on every page and the TV display.</p>
          <div className="flex gap-2">
            <label className="inline-flex cursor-pointer items-center rounded-lg bg-[#123B78] px-3 py-1.5 text-sm text-white hover:bg-[#092957]">
              Upload logo<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" data-testid="logo-upload-input" onChange={(e) => pickLogo(e.target.files?.[0])} />
            </label>
            {form.logo_data && <Button type="button" size="sm" variant="outline" data-testid="logo-reset-button" onClick={() => save.mutate({ logo_data: "" })}>Use default</Button>}
          </div>
          <div className="flex items-center gap-2 border-t border-[#EDF2F7] pt-2" data-testid="favicon-settings">
            <img src={form.favicon_data || form.logo_data || DEFAULT_FAVICON} alt="Browser tab icon" className="h-6 w-6 rounded object-contain" data-testid="favicon-preview" />
            <span className="text-xs text-[#505F79]">Browser tab icon</span>
            <label className="cursor-pointer rounded-md border border-[#E2E8F0] px-2 py-1 text-xs text-[#123B78] hover:bg-[#F1F5F9]">
              Change<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon" className="hidden" data-testid="favicon-upload-input" onChange={(e) => { pickLogo(e.target.files?.[0], "favicon_data"); e.target.value = ""; }} />
            </label>
            {form.favicon_data && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" data-testid="favicon-reset-button" onClick={() => save.mutate({ favicon_data: "" })}>Reset</Button>}
          </div>
        </div>
      </div>
      <AdminPassword />
    </div>
    <FooterEditor form={form} saving={save.isPending} onSave={(b) => save.mutate(b)} />
    <form className="grid gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }} data-testid="settings-form">
      {f("name", "Clinic name")}{f("tagline", "Tagline")}{f("phone", "Contact phone")}{f("address", "Address")}{f("opening_hours", "Opening hours & holidays")}{f("avg_consult_mins", "Default consultation (min)")}
      {f("max_tokens_per_doctor", "Max tokens per doctor / day (0 = unlimited)")}{f("dashboard_refresh_secs", "Dashboard refresh (seconds)")}
      {f("tv_ticker", "Waiting-room TV ticker message")}{f("tv_repeat", "TV announcement repeats (1–3)")}
      <div className="flex flex-wrap gap-6 sm:col-span-2">
        {([["booking_open", "Online booking open"], ["tv_announce_english", "TV repeats each call in English"]] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2 text-sm text-[#092957]">
            <input type="checkbox" data-testid={`settings-${k}`} checked={Boolean(form[k])} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} className="h-4 w-4 accent-[#08AFA0]" />{label}
          </label>
        ))}
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label>Supported languages ({form.supported_languages.length})</Label>
        <div className="flex flex-wrap gap-1.5">
          {LANGUAGES.map((l) => {
            const on = form.supported_languages.includes(l.code);
            return (
              <button type="button" key={l.code} data-testid={`settings-lang-${l.code}`}
                onClick={() => setForm({ ...form, supported_languages: on ? form.supported_languages.filter((c) => c !== l.code) : [...form.supported_languages, l.code] })}
                className={on ? "rounded-full bg-[#123B78] px-3 py-1 text-xs text-white" : "rounded-full border px-3 py-1 text-xs text-[#505F79]"}>{l.name}</button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-[#718096] sm:col-span-2">WhatsApp/SMS alerts: not configured (no provider credentials) — patients get in-app and browser notifications only. Nothing is ever reported as "sent" without provider confirmation.</p>
      <div className="sm:col-span-2"><Button type="submit" data-testid="save-settings-button" className="bg-[#123B78]">Save settings</Button></div>
    </form>
    </div>
  );
}

function AdminPassword() {
  const [oldPw, setOld] = useState("");
  const [newPw, setNew] = useState("");
  const change = useMutation({
    mutationFn: () => apiPost("/auth/change-password", { old_password: oldPw, new_password: newPw }),
    onSuccess: () => { toast.success("Admin password changed"); setOld(""); setNew(""); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <form className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-5" data-testid="admin-password-form"
      onSubmit={(e) => { e.preventDefault(); change.mutate(); }}>
      <p className="font-heading font-semibold text-[#092957]">Admin password</p>
      <div className="grid grid-cols-2 gap-2">
        <Input type="password" placeholder="Current password" value={oldPw} onChange={(e) => setOld(e.target.value)} data-testid="admin-old-password" autoComplete="current-password" />
        <Input type="password" placeholder="New password (min 8)" value={newPw} onChange={(e) => setNew(e.target.value)} data-testid="admin-new-password" autoComplete="new-password" />
      </div>
      <Button type="submit" size="sm" disabled={change.isPending || newPw.length < 8 || !oldPw} data-testid="admin-change-password-button" className="bg-[#123B78]">Change password</Button>
    </form>
  );
}

function Security() {
  const { data } = useQuery({ queryKey: ["audit"], queryFn: () => apiGet<AuditEntry[]>("/admin/audit?limit=150"), refetchInterval: 10000 });
  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white" data-testid="audit-log-table">
      <Table>
        <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Actor</TableHead><TableHead>Role</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>Details</TableHead></TableRow></TableHeader>
        <TableBody>
          {(data ?? []).map((e, i) => (
            <TableRow key={i}>
              <TableCell className="text-xs text-[#718096]">{e.ts ? new Date(e.ts).toLocaleString("en-IN") : ""}</TableCell>
              <TableCell className="font-mono text-xs">{e.actor}</TableCell>
              <TableCell className="text-xs">{e.role}</TableCell>
              <TableCell><Badge variant="outline" className={e.action.includes("failed") ? "border-[#E5484D] text-[#E5484D]" : ""}>{e.action}</Badge></TableCell>
              <TableCell className="text-xs">{e.target}</TableCell>
              <TableCell className="text-xs text-[#718096]">{e.details}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Reports() {
  const items = [
    ["Daily appointment report", "/api/admin/export/appointments.csv", "export-appointments-csv"],
    ["Doctor performance & waiting-time summary", "/api/admin/export/queue-report.csv", "export-queue-report-csv"],
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map(([label, href, id]) => (
        <a key={id} href={href} download data-testid={id} className="flex items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EDF5FD] text-[#123B78]"><FileDown className="h-5 w-5" /></span>
          <span><span className="block font-medium text-[#092957]">{label}</span><span className="text-xs text-[#718096]">CSV · today · masked phones</span></span>
        </a>
      ))}
      <p className="text-xs text-[#718096] sm:col-span-2">For PDF, open a CSV in a spreadsheet or print this page.</p>
    </div>
  );
}

function Console() {
  const { data: doctors = [] } = useQuery({ queryKey: ["admin-doctors"], queryFn: () => apiGet<DoctorAdminOut[]>("/admin/doctors") });
  return (
    <div className="space-y-5" data-testid="admin-console">
      <div><h1 className="font-heading text-2xl font-bold text-[#092957]">Clinic command console</h1><p className="text-sm text-[#718096]">Full control over doctors, queues, settings and security.</p></div>
      <Tabs defaultValue="dashboard">
        <TabsList className="flex-wrap" data-testid="admin-tabs">
          {["dashboard", "master", "queues", "doctors", "voice", "voicelab", "translations", "settings", "security", "reports"].map((k) => (
            <TabsTrigger key={k} value={k} data-testid={`admin-tab-${k}`} className="capitalize">{({ voice: "Voice AI", voicelab: "Voice lab", master: "Master controls" } as Record<string, string>)[k] ?? k}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="dashboard" className="mt-5"><Dashboard /></TabsContent>
        <TabsContent value="master" className="mt-5"><MasterControls /></TabsContent>
        <TabsContent value="voicelab" className="mt-5"><VoiceLab /></TabsContent>
        <TabsContent value="translations" className="mt-5"><TranslationReview /></TabsContent>
        <TabsContent value="queues" className="mt-5"><Queues doctors={doctors} /></TabsContent>
        <TabsContent value="doctors" className="mt-5"><Doctors doctors={doctors} /></TabsContent>
        <TabsContent value="voice" className="mt-5"><VoiceAI /></TabsContent>
        <TabsContent value="settings" className="mt-5"><Settings /></TabsContent>
        <TabsContent value="security" className="mt-5"><Security /></TabsContent>
        <TabsContent value="reports" className="mt-5"><Reports /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function AdminConsole() {
  return <StaffShell role="admin">{() => <Console />}</StaffShell>;
}


function FooterEditor({ form, saving, onSave }: { form: ClinicSettings; saving: boolean; onSave: (b: Partial<ClinicSettings>) => void }) {
  const [text, setText] = useState(form.footer_text);
  const [show, setShow] = useState(form.show_footer);
  const [links, setLinks] = useState<FooterLink[]>(form.footer_links);
  const [images, setImages] = useState<FooterImage[]>(form.footer_images ?? []);
  const addImage = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 300_000) { toast.error("Each footer image must be under 300 KB"); return; }
    const reader = new FileReader();
    reader.onload = () => setImages((cur) => [...cur, { data: String(reader.result), alt: file.name.replace(/\.[^.]+$/, ""), url: "" }]);
    reader.readAsDataURL(file);
  };
  const setImg = (i: number, k: "alt" | "url", v: string) => setImages(images.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const setLink = (i: number, k: keyof FooterLink, v: string) => setLinks(links.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-5" data-testid="footer-settings">
      <div className="flex items-center justify-between">
        <p className="font-heading font-semibold text-[#092957]">Website footer</p>
        <label className="flex items-center gap-2 text-sm text-[#092957]">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-[#08AFA0]" data-testid="footer-show-toggle" /> Show footer
        </label>
      </div>
      <div className="space-y-1">
        <Label htmlFor="footer-text">Footer text</Label>
        <Input id="footer-text" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} data-testid="footer-text-input" placeholder="e.g. Shree Clinic · Open 9–1, 5–9 · Emergency: 108" />
      </div>
      <div className="space-y-2">
        <Label>Footer links (https://, tel:, mailto: or /page)</Label>
        {links.map((l, i) => (
          <div key={i} className="flex gap-2" data-testid={`footer-link-row-${i}`}>
            <Input className="w-40" value={l.label} placeholder="Label" onChange={(e) => setLink(i, "label", e.target.value)} data-testid={`footer-link-label-${i}`} />
            <Input value={l.url} placeholder="https://… or tel:+91…" onChange={(e) => setLink(i, "url", e.target.value)} data-testid={`footer-link-url-${i}`} />
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove link" data-testid={`footer-link-remove-${i}`} onClick={() => setLinks(links.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        {links.length < 8 && <Button type="button" size="sm" variant="outline" data-testid="footer-add-link-button" onClick={() => setLinks([...links, { label: "", url: "" }])}><Plus className="me-1 h-4 w-4" />Add link</Button>}
      </div>
      <div className="space-y-2">
        <Label>Footer images (badges, partner logos, photos — up to 6, each under 300 KB)</Label>
        {images.map((m, i) => (
          <div key={i} className="flex items-center gap-2" data-testid={`footer-image-row-${i}`}>
            <img src={m.data} alt={m.alt} className="h-10 w-16 rounded-md border border-[#E2E8F0] object-contain" />
            <Input className="w-40" value={m.alt} placeholder="Description" onChange={(e) => setImg(i, "alt", e.target.value)} data-testid={`footer-image-alt-${i}`} />
            <Input value={m.url} placeholder="Optional link (https://…)" onChange={(e) => setImg(i, "url", e.target.value)} data-testid={`footer-image-url-${i}`} />
            <label className="cursor-pointer rounded-md border border-[#E2E8F0] px-2 py-1 text-xs text-[#123B78] hover:bg-[#F1F5F9]">
              Replace<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" data-testid={`footer-image-replace-${i}`}
                onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 300_000) { toast.error("Each footer image must be under 300 KB"); return; }
                  const r = new FileReader(); r.onload = () => setImages((cur) => cur.map((x, j) => (j === i ? { ...x, data: String(r.result) } : x))); r.readAsDataURL(f); }} />
            </label>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove image" data-testid={`footer-image-remove-${i}`} onClick={() => setImages(images.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        {images.length < 6 && (
          <label className="inline-flex cursor-pointer items-center rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-sm text-[#123B78] hover:bg-[#F1F5F9]">
            <Plus className="me-1 h-4 w-4" />Add image<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" data-testid="footer-image-upload-input" onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        )}
      </div>
      <Button type="button" size="sm" disabled={saving} className="bg-[#123B78]" data-testid="footer-save-button"
        onClick={() => onSave({ footer_text: text, show_footer: show, footer_images: images, footer_links: links.filter((l) => l.label.trim() && l.url.trim()) })}>Save footer</Button>
    </div>
  );
}
