// Live queue table shared by the doctor dashboard and the admin console.
// Rows are server-ordered; called rows glow; swap mode makes rows selectable.

import { motion } from "motion/react";
import { Ban, CheckCircle2, MoreHorizontal, Play, UserX, Users } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/bits";
import { useLang } from "@/i18n";
import { num, timeLabel } from "@/lib/format";
import type { QueueOut, QueueRow } from "@/lib/types";
import { cn } from "@/lib/utils";

export type QueueAction = "start" | "complete" | "no_show" | "skip" | "cancel";

export function QueueTable({
  queue,
  swapMode = false,
  selected = [],
  onToggleRow,
  onAction,
}: {
  queue: QueueOut | undefined;
  swapMode?: boolean;
  selected?: string[];
  onToggleRow?: (id: string) => void;
  onAction: (action: QueueAction, appt: QueueRow) => void;
}) {
  const { t, lang } = useLang();
  if (!queue) return null;

  return (
    <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs" data-testid="queue-table">
      <Table>
        <TableHeader>
          <TableRow className="bg-[#F6F8FA] hover:bg-[#F6F8FA]">
            <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#505F79]">#</TableHead>
            <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#505F79]">Token</TableHead>
            <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#505F79]">Patient</TableHead>
            <TableHead className="hidden text-xs font-semibold uppercase tracking-wider text-[#505F79] sm:table-cell">Phone</TableHead>
            <TableHead className="hidden text-xs font-semibold uppercase tracking-wider text-[#505F79] md:table-cell">Arrival</TableHead>
            <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#505F79]">Waiting</TableHead>
            <TableHead className="text-xs font-semibold uppercase tracking-wider text-[#505F79]">Status</TableHead>
            <TableHead className="text-right text-xs font-semibold uppercase tracking-wider text-[#505F79]">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {queue.rows.map((row, idx) => {
            const active = row.status === "waiting" || row.status === "called" || row.status === "in_consultation";
            const selectedRow = selected.includes(row.id);
            return (
              <motion.tr
                key={row.id}
                layout
                data-testid={`queue-row-${row.token_label}`}
                onClick={() => swapMode && active && onToggleRow?.(row.id)}
                className={cn(
                  "border-b border-[#EDF2F7] transition-colors",
                  row.status === "called" && "border-l-4 border-l-[#08AD59] bg-[#E6FFFA] font-medium",
                  row.status === "in_consultation" && "border-l-4 border-l-[#08AFA0] bg-[#E6FFFA]",
                  swapMode && active && "cursor-pointer hover:bg-[#EDF5FD]",
                  selectedRow && "bg-[#D9ECFB]",
                  !active && "text-[#718096]",
                )}
              >
                <TableCell className="font-medium text-[#718096]">
                  {swapMode && active ? (
                    <span className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-full border text-xs",
                      selectedRow ? "border-[#08AFA0] bg-[#08AFA0] text-white" : "border-[#CBD5E1]",
                    )}>
                      {row.position ? num(row.position, lang.code) : ""}
                    </span>
                  ) : (
                    row.position ? num(row.position, lang.code) : ""
                  )}
                </TableCell>
                <TableCell>
                  <span className="font-heading font-bold text-[#123B78]">{row.token_label}</span>
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#94A3B8]" />
                    {row.patient_name}
                  </span>
                </TableCell>
                <TableCell className="hidden sm:table-cell font-mono text-sm text-[#718096]">{row.phone_masked}</TableCell>
                <TableCell className="hidden md:table-cell text-sm text-[#718096]">{timeLabel(row.booked_at, lang.code)}</TableCell>
                <TableCell className="text-sm">{row.wait_mins > 0 ? `${num(row.wait_mins, lang.code)} min` : "—"}</TableCell>
                <TableCell><StatusBadge status={row.status} /></TableCell>
                <TableCell className="text-right">
                  {row.status === "called" && (
                    <Button size="sm" data-testid={`start-consultation-${row.token_label}`}
                      onClick={() => onAction("start", row)}
                      className="bg-[#08AFA0] hover:bg-[#07998B] text-white rounded-lg">
                      <Play className="mr-1 h-3.5 w-3.5" /> Start
                    </Button>
                  )}
                  {row.status === "in_consultation" && (
                    <Button size="sm" data-testid={`complete-consultation-${row.token_label}`}
                      onClick={() => onAction("complete", row)}
                      className="bg-[#08AD59] hover:bg-[#07984F] text-white rounded-lg">
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Complete
                    </Button>
                  )}
                  {(row.status === "waiting" || row.status === "called") && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button variant="ghost" size="icon-sm" data-testid={`row-menu-${row.token_label}`} aria-label="More actions" />
                        }
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onAction("no_show", row)} data-testid={`no-show-${row.token_label}`}>
                          <UserX className="mr-2 h-4 w-4" /> {t("statusNoShow")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onAction("skip", row)} data-testid={`skip-${row.token_label}`}>
                          <Ban className="mr-2 h-4 w-4" /> {t("statusSkipped")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onAction("cancel", row)} data-testid={`cancel-booking-${row.token_label}`} variant="destructive">
                          {t("cancelBooking")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </motion.tr>
            );
          })}
          {queue.rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="py-10 text-center text-sm text-[#718096]">
                <Users className="mx-auto mb-2 h-8 w-8 text-[#CBD5E1]" />
                {t("noneServing")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
