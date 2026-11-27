// Small shared building blocks: animated counters, stat cards, status badges, empty states.

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useLang } from "@/i18n";
import type { ApptStatus } from "@/lib/types";

export function CountUp({ value, className }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current;
    const to = value;
    prev.current = value;
    if (from === to) return;
    const start = performance.now();
    const dur = 600;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{display}</span>;
}

export function StatCard({
  label,
  value,
  icon: Icon,
  sub,
  tone = "navy",
  delay = 0,
  testId,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  sub?: string;
  tone?: "navy" | "teal" | "green" | "amber";
  delay?: number;
  testId?: string;
}) {
  const tones: Record<string, string> = {
    navy: "from-[#123B78] to-[#092957]",
    teal: "from-[#08AFA0] to-[#067A70]",
    green: "from-[#08AD59] to-[#067A40]",
    amber: "from-[#F59E0B] to-[#C77800]",
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm"
      data-testid={testId}
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#718096]">{label}</p>
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br text-white", tones[tone])}>
          <Icon className="h-4.5 w-4.5" strokeWidth={2.2} />
        </span>
      </div>
      <p className="mt-2 font-heading text-3xl font-bold tracking-tight text-[#092957]">
        <CountUp value={value} />
      </p>
      {sub && <p className="mt-1 text-xs text-[#718096]">{sub}</p>}
    </motion.div>
  );
}

const STATUS_STYLES: Record<ApptStatus, { cls: string; key: string; dot?: string }> = {
  waiting: { cls: "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]", key: "statusWaiting" },
  called: { cls: "bg-[#08AD59] text-white border-[#08AD59] animate-pulse", key: "statusCalled" },
  in_consultation: { cls: "bg-[#08AFA0] text-white border-[#08AFA0]", key: "statusInProgress" },
  completed: { cls: "bg-[#D1FAE5] text-[#065F46] border-[#A7F3D0]", key: "statusCompleted" },
  cancelled: { cls: "bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]", key: "statusCancelled" },
  no_show: { cls: "bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]", key: "statusNoShow" },
  skipped: { cls: "bg-[#E2E8F0] text-[#475569] border-[#CBD5E1]", key: "statusSkipped" },
};

export function StatusBadge({ status }: { status: ApptStatus }) {
  const { t } = useLang();
  const s = STATUS_STYLES[status] ?? STATUS_STYLES.waiting;
  return (
    <Badge className={cn("gap-1.5 border font-medium", s.cls)} variant="outline" data-testid={`status-badge-${status}`}>
      {s.dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {t(s.key)}
    </Badge>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  sub,
}: {
  icon: LucideIcon;
  title: string;
  sub?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D9E2EC] bg-white/60 px-6 py-12 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EDF5FD] text-[#123B78]">
        <Icon className="h-7 w-7" strokeWidth={1.8} />
      </span>
      <p className="mt-4 font-heading font-semibold text-[#092957]">{title}</p>
      {sub && <p className="mt-1 max-w-sm text-sm text-[#718096]">{sub}</p>}
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} />;
}
