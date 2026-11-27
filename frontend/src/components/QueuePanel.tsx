// Live queue control panel (doctor + admin): call next, pause/resume, swap two patients,
// start/complete/no-show/skip/cancel-with-reason. Polls every 4s; mutations invalidate.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeftRight, Megaphone, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QueueTable, type QueueAction } from "@/components/QueueTable";
import { SkeletonBlock } from "@/components/bits";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import type { QueueOut, QueueRow } from "@/lib/types";

const ACTION_PATH: Record<Exclude<QueueAction, "cancel">, string> = {
  start: "start", complete: "complete", no_show: "no-show", skip: "skip",
};

function errMsg(e: unknown): string {
  if (e instanceof ApiError && e.body && typeof e.body === "object" && "detail" in e.body) return String((e.body as { detail: unknown }).detail);
  return "Action failed";
}

export function QueuePanel({ doctorId }: { doctorId: string }) {
  const qc = useQueryClient();
  const [swapMode, setSwapMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [cancelRow, setCancelRow] = useState<QueueRow | null>(null);
  const [reason, setReason] = useState("");

  const key = ["queue", doctorId];
  const { data, isLoading, isError } = useQuery({
    queryKey: key, queryFn: () => apiGet<QueueOut>(`/queue/${doctorId}`), refetchInterval: 4000, enabled: Boolean(doctorId),
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["analytics"] }); void qc.invalidateQueries({ queryKey: ["admin-stats"] }); };

  const run = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => apiPost(path, body),
    onSuccess: refresh,
    onError: (e) => toast.error(errMsg(e)),
  });

  const onAction = (action: QueueAction, row: QueueRow) => {
    if (action === "cancel") { setCancelRow(row); setReason(""); return; }
    run.mutate({ path: `/queue/appointments/${row.id}/${ACTION_PATH[action]}` }, { onSuccess: () => toast.success(`${row.token_label} updated`) });
  };

  const toggleRow = (id: string) => {
    const row = data?.rows.find((r) => r.id === id);
    if (row?.status !== "waiting") { toast.message("Only waiting patients can be swapped"); return; }
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2)));
  };

  const doSwap = () => {
    if (selected.length !== 2) return;
    run.mutate({ path: "/queue/swap", body: { a_id: selected[0], b_id: selected[1] } }, {
      onSuccess: () => { toast.success("Positions swapped"); setSelected([]); setSwapMode(false); },
    });
  };

  return (
    <div className="space-y-4" data-testid="queue-panel">
      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="call-next-button" disabled={run.isPending || !data?.waiting} className="rounded-xl bg-[#08AFA0] hover:bg-[#07998B]"
          onClick={() => run.mutate({ path: `/queue/${doctorId}/call-next` }, { onSuccess: (r) => toast.success(`Called ${(r as { called: string }).called}`) })}>
          <Megaphone className="me-1.5 h-4 w-4" /> Call next
        </Button>
        {data?.paused ? (
          <Button variant="outline" data-testid="resume-queue-button" onClick={() => run.mutate({ path: `/queue/${doctorId}/resume` })}><Play className="me-1.5 h-4 w-4" /> Resume queue</Button>
        ) : (
          <Button variant="outline" data-testid="pause-queue-button" onClick={() => run.mutate({ path: `/queue/${doctorId}/pause` })}><Pause className="me-1.5 h-4 w-4" /> Pause queue</Button>
        )}
        <Button variant={swapMode ? "default" : "outline"} data-testid="swap-mode-button" onClick={() => { setSwapMode(!swapMode); setSelected([]); }}
          className={swapMode ? "bg-[#123B78]" : ""}><ArrowLeftRight className="me-1.5 h-4 w-4" /> {swapMode ? "Exit swap" : "Swap two patients"}</Button>
        {swapMode && (
          <Button data-testid="confirm-swap-button" disabled={selected.length !== 2 || run.isPending} onClick={doSwap} className="rounded-xl bg-[#08AD59] hover:bg-[#07984F]">
            Swap selected ({selected.length}/2)
          </Button>
        )}
        <span className="ms-auto flex gap-3 text-sm text-[#505F79]">
          <span data-testid="queue-waiting-count">Waiting <b className="text-[#092957]">{data?.waiting ?? 0}</b></span>
          <span data-testid="queue-completed-count">Done <b className="text-[#092957]">{data?.completed ?? 0}</b></span>
          <span>Now <b className="text-[#08AFA0]" data-testid="queue-now-serving">{data?.now_serving ?? "—"}</b></span>
        </span>
      </div>
      {data?.paused && <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm text-[#92400E]" data-testid="queue-paused-banner">Queue is paused — patients see a delay notice.</p>}
      {swapMode && <p className="text-sm text-[#505F79]">Tap two waiting rows, then "Swap selected" to exchange their positions.</p>}
      {isLoading && <SkeletonBlock className="h-64" />}
      {isError && <p className="text-sm text-[#E5484D]">Could not load the queue.</p>}
      <QueueTable queue={data} swapMode={swapMode} selected={selected} onToggleRow={toggleRow} onAction={onAction} />

      <Dialog open={Boolean(cancelRow)} onOpenChange={(o) => !o && setCancelRow(null)}>
        <DialogContent data-testid="staff-cancel-dialog">
          <DialogHeader><DialogTitle>Cancel {cancelRow?.token_label}?</DialogTitle></DialogHeader>
          <Textarea data-testid="cancel-reason-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (recorded in the audit trail)" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelRow(null)}>Keep</Button>
            <Button data-testid="confirm-staff-cancel-button" className="bg-[#E5484D] hover:bg-[#C93B40]"
              onClick={() => cancelRow && run.mutate({ path: `/queue/appointments/${cancelRow.id}/cancel`, body: { reason } }, { onSuccess: () => { toast.success("Booking cancelled"); setCancelRow(null); } })}>
              Cancel booking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
