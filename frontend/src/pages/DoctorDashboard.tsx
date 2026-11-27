// Doctor workspace: Home stats, live queue (with swap), analytics graphs, profile + password.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Activity, CheckCircle2, Clock, Hourglass, KeyRound, UserX, Users } from "lucide-react";
import { StaffShell } from "@/components/StaffShell";
import { QueuePanel } from "@/components/QueuePanel";
import { StatCard } from "@/components/bits";
import { ChartCard, HourlyChart, TrendChart } from "@/components/charts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiGet, apiPost } from "@/lib/api";
import type { DoctorAnalytics, DoctorPublic, QueueOut, StaffUser } from "@/lib/types";

function Workspace({ me }: { me: StaffUser }) {
  const doctorId = me.doctor_id ?? "";
  const queue = useQuery({ queryKey: ["queue", doctorId], queryFn: () => apiGet<QueueOut>(`/queue/${doctorId}`), refetchInterval: 4000, enabled: Boolean(doctorId) });
  const analytics = useQuery({ queryKey: ["analytics", doctorId], queryFn: () => apiGet<DoctorAnalytics>(`/queue/${doctorId}/analytics`), enabled: Boolean(doctorId) });
  const profile = useQuery({ queryKey: ["doctor", doctorId], queryFn: () => apiGet<DoctorPublic>(`/doctors/${doctorId}`), enabled: Boolean(doctorId) });
  const [pw, setPw] = useState({ old: "", next: "" });

  const q = queue.data;
  const a = analytics.data;
  const current = q?.rows.find((r) => r.status === "in_consultation" || r.status === "called");

  const changePw = async () => {
    try {
      await apiPost("/auth/change-password", { old_password: pw.old, new_password: pw.next });
      toast.success("Password changed");
      setPw({ old: "", next: "" });
    } catch { toast.error("Current password is incorrect, or new password too short"); }
  };

  return (
    <div className="space-y-6" data-testid="doctor-dashboard">
      <div>
        <h1 className="font-heading text-2xl font-bold text-[#092957]">Good day, {me.name}</h1>
        <p className="text-sm text-[#718096]">{profile.data?.specialization} · {profile.data?.start_time}–{profile.data?.end_time}</p>
      </div>
      <Tabs defaultValue="home">
        <TabsList data-testid="doctor-tabs">
          <TabsTrigger value="home" data-testid="doctor-tab-home">Home</TabsTrigger>
          <TabsTrigger value="queue" data-testid="doctor-tab-queue">My Queue</TabsTrigger>
          <TabsTrigger value="analytics" data-testid="doctor-tab-analytics">Analytics</TabsTrigger>
          <TabsTrigger value="profile" data-testid="doctor-tab-profile">Profile</TabsTrigger>
        </TabsList>

        <TabsContent value="home" className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Today's appointments" value={a?.today_total ?? 0} icon={Users} testId="stat-today-total" />
            <StatCard label="Waiting" value={q?.waiting ?? 0} icon={Hourglass} tone="amber" delay={0.05} testId="stat-waiting" />
            <StatCard label="Completed" value={q?.completed ?? 0} icon={CheckCircle2} tone="green" delay={0.1} testId="stat-completed" />
            <StatCard label="Avg consult (min)" value={a?.avg_consult_mins ?? 0} icon={Clock} tone="teal" delay={0.15} testId="stat-avg-consult" />
          </div>
          <div className="rounded-2xl border border-[#08AFA0]/30 bg-gradient-to-r from-[#E6FFFA] to-white p-5" data-testid="current-consultation">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#067A70]">Current consultation</p>
            {current ? (
              <p className="mt-1 font-heading text-xl font-bold text-[#092957]">{current.token_label} · {current.patient_name} <span className="text-sm font-normal text-[#505F79]">({current.status.replace("_", " ")})</span></p>
            ) : <p className="mt-1 text-[#505F79]">No patient in the room. Use “Call next” in My Queue.</p>}
          </div>
          <QueuePanel doctorId={doctorId} />
        </TabsContent>

        <TabsContent value="queue" className="mt-5"><QueuePanel doctorId={doctorId} /></TabsContent>

        <TabsContent value="analytics" className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Served today" value={q?.completed ?? 0} icon={CheckCircle2} tone="green" />
            <StatCard label="Avg wait (min)" value={a?.avg_wait_mins ?? 0} icon={Hourglass} tone="amber" />
            <StatCard label="Avg consult (min)" value={a?.avg_consult_mins ?? 0} icon={Activity} tone="teal" />
            <StatCard label="No-show rate %" value={a?.no_show_rate ?? 0} icon={UserX} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <ChartCard title="Appointments — last 7 days" testId="doctor-trend-chart">{a && <TrendChart data={a.trend} />}</ChartCard>
            <ChartCard title="Peak hours today" testId="doctor-hourly-chart">{a && <HourlyChart data={a.hourly} />}</ChartCard>
          </div>
        </TabsContent>

        <TabsContent value="profile" className="mt-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6" data-testid="doctor-profile-card">
              <p className="font-heading text-lg font-semibold text-[#092957]">{profile.data?.name}</p>
              <p className="text-sm text-[#505F79]">{profile.data?.specialization}</p>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-[#718096]">Consultation hours</dt><dd>{profile.data?.start_time}–{profile.data?.end_time}</dd></div>
                <div className="flex justify-between"><dt className="text-[#718096]">Avg consultation</dt><dd>{profile.data?.avg_consult_mins} min</dd></div>
                <div className="flex justify-between"><dt className="text-[#718096]">Languages</dt><dd>{profile.data?.languages.join(", ")}</dd></div>
                <div className="flex justify-between"><dt className="text-[#718096]">Username</dt><dd className="font-mono">{me.username}</dd></div>
              </dl>
              <p className="mt-4 text-xs text-[#718096]">Profile details are managed by the clinic administrator.</p>
            </div>
            <form className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-6" onSubmit={(e) => { e.preventDefault(); void changePw(); }}>
              <p className="flex items-center gap-2 font-heading font-semibold text-[#092957]"><KeyRound className="h-4 w-4" /> Change password</p>
              <div className="space-y-1"><Label htmlFor="old-pw">Current password</Label><Input id="old-pw" type="password" data-testid="old-password-input" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} /></div>
              <div className="space-y-1"><Label htmlFor="new-pw">New password</Label><Input id="new-pw" type="password" data-testid="new-password-input" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></div>
              <Button type="submit" data-testid="change-password-button" className="bg-[#123B78]">Update password</Button>
            </form>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function DoctorDashboard() {
  return <StaffShell role="doctor">{(me) => <Workspace me={me} />}</StaffShell>;
}
