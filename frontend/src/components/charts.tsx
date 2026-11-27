// Shared recharts blocks (trend area + hourly bars) used by doctor and admin analytics.

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { HourlyPoint, TrendPoint } from "@/lib/types";

export function ChartCard({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm" data-testid={testId}>
      <p className="mb-3 font-heading text-sm font-semibold text-[#092957]">{title}</p>
      <div className="h-56">{children}</div>
    </div>
  );
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  const rows = data.map((d) => ({ ...d, day: d.date.slice(5) }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={rows}>
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#08AFA0" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#08AFA0" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#EDF2F7" vertical={false} />
        <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} width={28} />
        <Tooltip />
        <Area type="monotone" dataKey="count" name="Booked" stroke="#123B78" strokeWidth={2} fill="url(#trendFill)" />
        <Area type="monotone" dataKey="completed" name="Completed" stroke="#08AD59" strokeWidth={2} fill="transparent" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function HourlyChart({ data }: { data: HourlyPoint[] }) {
  const rows = data.filter((d) => d.hour >= 7 && d.hour <= 21).map((d) => ({ ...d, label: `${d.hour}:00` }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows}>
        <CartesianGrid stroke="#EDF2F7" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#718096" }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#718096" }} axisLine={false} tickLine={false} width={28} />
        <Tooltip />
        <Bar dataKey="count" name="Bookings" fill="#08AFA0" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
