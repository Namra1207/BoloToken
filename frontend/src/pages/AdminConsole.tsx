// Admin console: dashboard, all queues, doctor management, voice AI analytics, clinic
// settings, audit/login history, CSV reports. Every call is server-gated to role=admin.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, CalendarCheck, CheckCircle2, Clock, FileDown, Hourglass, Mic, Plus, Stethoscope, Users, XCircle } from "lucide-react";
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
import type { AdminStats, AuditEntry, ClinicSettings, DoctorAdminOut, DoctorCreate, VoiceAnalytics } from "@/lib/types";

const errMsg = (e: unknown) => (e instanceof ApiError && e.body && typeof e.body === "object" && "detail" in e.body ? String((e.body as { detail: unknown }).detail) : "Request failed");

const EMPTY_DOCTOR: DoctorCreate = {
  name: "", username: "", password: "", specialization: "General Physician", languages: ["en", "hi"],
  avg_consult_mins: 12, start_time: "09:00", end_time: "13:00", weekdays: [0, 1, 2, 3, 4, 5], about: "", name_variants: [],
};

function Dashboard() {
  const { data: s } = useQuery({ queryKey: ["admin-stats"], queryFn: () => apiGet<AdminStats>("/admin/stats"), refetchInterval: 8000 });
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
                  <Button size="sm" variant="outline" data-testid={`reset-password-${d.username}`} onClick={() => setResetFor(d)}>Reset password</Button>
                  <Button size="sm" variant="outline" data-testid={`toggle-doctor-${d.username}`} onClick={() => toggle.mutate(d)}>{d.active ? "Deactivate" : "Activate"}</Button>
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
  const { data: st } = useQuery({ queryKey: ["voice-status"], queryFn: () => apiGet<{ server_asr: boolean; server_tts: boolean; server_tts_languages: string[] }>("/voice/status") });
  const browserAsr = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  const name = (c: string) => LANGUAGES.find((l) => l.code === c)?.name ?? c;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3" data-testid="engine-status-panel">
        {[
          ["Browser speech (engine 1)", browserAsr, "Web Speech API in this browser"],
          ["Server ASR — ElevenLabs Scribe (engine 2)", st?.server_asr ?? false, "Fallback transcription; audio never stored"],
          ["Server TTS — ElevenLabs", st?.server_tts ?? false, `Languages: ${(st?.server_tts_languages ?? []).join(", ") || "—"}; others use matching browser voices`],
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
    mutationFn: () => apiPut<ClinicSettings>("/admin/settings", form),
    onSuccess: () => { toast.success("Settings saved"); void qc.invalidateQueries({ queryKey: ["settings"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!form) return <div className="skeleton h-64 rounded-2xl" />;
  const f = (k: keyof ClinicSettings, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`set-${k}`}>{label}</Label>
      <Input id={`set-${k}`} data-testid={`settings-${k}`} value={String(form[k])}
        onChange={(e) => setForm({ ...form, [k]: k === "avg_consult_mins" ? Number(e.target.value) : e.target.value })} />
    </div>
  );
  return (
    <form className="grid gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} data-testid="settings-form">
      {f("name", "Clinic name")}{f("phone", "Contact phone")}{f("address", "Address")}{f("opening_hours", "Opening hours & holidays")}{f("avg_consult_mins", "Default consultation (min)")}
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
          {["dashboard", "queues", "doctors", "voice", "settings", "security", "reports"].map((k) => (
            <TabsTrigger key={k} value={k} data-testid={`admin-tab-${k}`} className="capitalize">{k === "voice" ? "Voice AI" : k}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="dashboard" className="mt-5"><Dashboard /></TabsContent>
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
