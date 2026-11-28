// Admin "master" controls: one-click clinic-wide actions + full appointment editing.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, CheckCheck, DoorClosed, DoorOpen, MonitorPlay, Pause, Play, Power, PowerOff, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
import type { Appointment, AppointmentAdminUpdate, ClinicSettings, MasterResult } from "@/lib/types";

export const errMsg = (e: unknown) => (e instanceof ApiError && e.body && typeof e.body === "object" && "detail" in e.body ? String((e.body as { detail: unknown }).detail) : "Request failed");

interface Action { id: string; label: string; note: string; icon: typeof Pause; destructive?: boolean }
const ACTIONS: Action[] = [
  { id: "pause_all", label: "Pause all queues", note: "Every doctor's queue shows as paused", icon: Pause },
  { id: "resume_all", label: "Resume all queues", note: "Un-pause every queue", icon: Play },
  { id: "close_booking", label: "Close online booking", note: "Patients can't book new tokens", icon: DoorClosed },
  { id: "open_booking", label: "Open online booking", note: "Patients can book again", icon: DoorOpen },
  { id: "complete_in_consultation", label: "Complete all in consultation", note: "Mark current consultations done", icon: CheckCheck },
  { id: "no_show_called", label: "Mark called as no-show", note: "Everyone called but not in → no-show", icon: UserX, destructive: true },
  { id: "cancel_all_today", label: "Cancel all of today's waiting tokens", note: "Use when the clinic closes unexpectedly", icon: Ban, destructive: true },
  { id: "deactivate_all_doctors", label: "Deactivate all doctors", note: "Blocks doctor logins and hides them from booking", icon: PowerOff, destructive: true },
  { id: "activate_all_doctors", label: "Activate all doctors", note: "Re-enable every doctor", icon: Power },
];

const STATUSES = ["waiting", "called", "in_consultation", "completed", "skipped", "cancelled", "no_show"];

export function MasterControls() {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const { data: settings } = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<ClinicSettings>("/admin/settings") });
  const run = useMutation({
    mutationFn: (a: Action) => apiPost<MasterResult>(`/admin/master/${a.id}${a.destructive ? "?confirm=true" : ""}`),
    onSuccess: (r) => {
      toast.success(`Done — ${r.affected} affected`);
      setConfirm(null);
      void qc.invalidateQueries();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className="space-y-5" data-testid="master-controls">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#123B78]/20 bg-gradient-to-r from-[#EDF5FD] to-white p-4">
        <Badge className={settings?.booking_open === false ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#D1FAE5] text-[#065F46]"} data-testid="booking-open-badge">
          Online booking {settings?.booking_open === false ? "closed" : "open"}
        </Badge>
        <span className="text-sm text-[#505F79]">Every action applies instantly, clinic-wide, and is written to the audit log.</span>
        <Link to="/tv" target="_blank" className="ms-auto inline-flex items-center gap-1 text-sm font-medium text-[#123B78] hover:underline" data-testid="open-tv-display-link">
          <MonitorPlay className="h-4 w-4" /> Open waiting-room TV
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ACTIONS.map((a) => (
          <button key={a.id} type="button" data-testid={`master-action-${a.id}`} disabled={run.isPending}
            onClick={() => (a.destructive ? setConfirm(a) : run.mutate(a))}
            className={`group flex items-start gap-3 rounded-2xl border bg-white p-4 text-start shadow-xs transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-md ${a.destructive ? "border-[#FCA5A5] hover:border-[#E5484D]" : "border-[#E2E8F0] hover:border-[#08AFA0]"}`}>
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${a.destructive ? "bg-[#FEE2E2] text-[#B91C1C]" : "bg-[#E6FFFA] text-[#067A70]"}`}><a.icon className="h-5 w-5" /></span>
            <span><span className="block font-medium text-[#092957]">{a.label}</span><span className="text-xs text-[#718096]">{a.note}</span></span>
          </button>
        ))}
      </div>
      <AppointmentsEditor />
      <Dialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent data-testid="master-confirm-dialog">
          <DialogHeader>
            <DialogTitle>{confirm?.label}?</DialogTitle>
            <DialogDescription>{confirm?.note}. This cannot be undone automatically.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button data-testid="master-confirm-button" className="bg-[#E5484D] hover:bg-[#C93C40]" onClick={() => confirm && run.mutate(confirm)}>Yes, do it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AppointmentsEditor() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const { data = [] } = useQuery({ queryKey: ["admin-appointments"], queryFn: () => apiGet<Appointment[]>("/admin/appointments"), refetchInterval: 8000 });
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: AppointmentAdminUpdate }) => apiPut<Appointment>(`/admin/appointments/${id}`, body),
    onSuccess: (a) => { toast.success(`${a.token_label} updated`); void qc.invalidateQueries(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rows = data.filter((a) => !q || `${a.token_label} ${a.patient_name} ${a.doctor_name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white" data-testid="admin-appointments-editor">
      <div className="flex items-center justify-between gap-3 border-b border-[#EDF2F7] p-4">
        <p className="font-heading font-semibold text-[#092957]">Edit any appointment today ({data.length})</p>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search token, patient, doctor" className="w-64" data-testid="admin-appointments-search" />
      </div>
      <Table>
        <TableHeader><TableRow><TableHead>Token</TableHead><TableHead>Patient</TableHead><TableHead>Doctor</TableHead><TableHead>Phone</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.map((a) => (
            <TableRow key={a.id} data-testid={`admin-appt-row-${a.token_label}`}>
              <TableCell className="font-mono font-semibold">{a.token_label}</TableCell>
              <TableCell>
                <div className="flex gap-1">
                  <Input className="h-8 w-44" value={names[a.id] ?? a.patient_name} data-testid={`admin-appt-name-${a.token_label}`}
                    onChange={(e) => setNames({ ...names, [a.id]: e.target.value })} />
                  {names[a.id] !== undefined && names[a.id] !== a.patient_name && (
                    <Button size="sm" data-testid={`admin-appt-save-${a.token_label}`} onClick={() => edit.mutate({ id: a.id, body: { patient_name: names[a.id] } })}>Save</Button>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-sm">{a.doctor_name}</TableCell>
              <TableCell className="font-mono text-xs">{a.phone_masked}</TableCell>
              <TableCell>
                <Select value={a.status} onValueChange={(v: string) => edit.mutate({ id: a.id, body: { status: v } })}>
                  <SelectTrigger className="h-8 w-40 text-xs" data-testid={`admin-appt-status-${a.token_label}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>)}</SelectContent>
                </Select>
              </TableCell>
            </TableRow>
          ))}
          {!rows.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-sm text-[#718096]">No appointments today</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  );
}
