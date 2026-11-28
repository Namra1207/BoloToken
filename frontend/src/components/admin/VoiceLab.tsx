// Multilingual speech-testing lab: record a reference sentence with a chosen engine, score
// WER/CER on the server, rate naturalness, and see per-language pass/fail against thresholds.
// Nothing here is pre-filled — every number comes from tests run in this clinic.
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Mic, Square, Trash2, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { LANGUAGES, findLanguage, voiceCaps } from "@/i18n/languages";
import type { ModelCatalogEntry, VoiceTestIn, VoiceTestOut, VoiceTestSummary } from "@/lib/types";
import { createServerEngine, createWebSpeechEngine, type AsrEngine } from "@/voice/asr";
import { speaker } from "@/voice/tts";
import { errMsg } from "./MasterControls";

const SAMPLES: Record<string, string> = {
  en: "I want to see Doctor Mehta today, my number is 98765 43210",
  hi: "मुझे आज डॉक्टर मेहता को दिखाना है",
  gu: "મારે આજે ડૉક્ટર મહેતાને બતાવવું છે",
};
const ENGINES = [["server", "Cloud AI (auto)"], ["local_whisper", "Local faster-whisper"], ["web_speech", "Browser"]] as const;
const CATS = ["short", "long", "doctor_name", "numbers", "code_mixed", "token"];
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function VoiceLab() {
  const qc = useQueryClient();
  const [lang, setLang] = useState("gu");
  const [engineId, setEngineId] = useState<string>("server");
  const [reference, setReference] = useState(SAMPLES.gu);
  const [category, setCategory] = useState("short");
  const [environment, setEnvironment] = useState("quiet");
  const [speakerDesc, setSpeakerDesc] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<VoiceTestOut | null>(null);
  const eng = useRef<AsrEngine | null>(null);
  const started = useRef(0);

  const { data: summary } = useQuery({ queryKey: ["voice-tests-summary"], queryFn: () => apiGet<VoiceTestSummary>("/voice/tests/summary") });
  const { data: tests = [] } = useQuery({ queryKey: ["voice-tests"], queryFn: () => apiGet<VoiceTestOut[]>("/voice/tests") });
  const { data: catalog = [] } = useQuery({ queryKey: ["voice-catalog"], queryFn: () => apiGet<ModelCatalogEntry[]>("/voice/catalog") });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["voice-tests"] }); void qc.invalidateQueries({ queryKey: ["voice-tests-summary"] }); };

  const save = useMutation({
    mutationFn: (body: VoiceTestIn) => apiPost<VoiceTestOut>("/voice/tests", body),
    onSuccess: (r) => { setLast(r); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const rate = useMutation({
    mutationFn: (body: VoiceTestIn) => apiPost<VoiceTestOut>("/voice/tests", body),
    onSuccess: () => { toast.success("Naturalness rating saved"); refresh(); },
  });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/voice/tests/${id}`), onSuccess: refresh });

  const start = async () => {
    const cb = { onAutoStop: () => { void stop(); } };
    const e = engineId === "web_speech" ? createWebSpeechEngine(cb) : createServerEngine(cb, engineId as "server" | "local_whisper");
    if (!e) { toast.error("Browser speech recognition is not available here"); return; }
    try {
      eng.current = e;
      await e.start(lang, findLanguage(lang)?.bcp47 ?? "en-IN");
      started.current = performance.now();
      setRecording(true);
    } catch { toast.error("Microphone blocked"); }
  };
  const stop = async () => {
    const e = eng.current;
    eng.current = null;
    if (!e) return;
    setRecording(false);
    setBusy(true);
    const res = await e.stop();
    setBusy(false);
    save.mutate({ language: lang, engine: res.engine, reference, hypothesis: res.text, latency_ms: res.latencyMs,
      category, environment, speaker: speakerDesc, detected_ok: null, naturalness: null });
  };

  return (
    <div className="space-y-6" data-testid="voice-lab">
      <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-5">
          <p className="font-heading font-semibold text-[#092957]">Run a recognition test</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label>Language</Label>
              <Select value={lang} onValueChange={(v: string) => { setLang(v); setReference(SAMPLES[v] ?? ""); }}>
                <SelectTrigger data-testid="lab-language-select"><SelectValue>{(v) => findLanguage(v as string)?.name ?? (v as string)}</SelectValue></SelectTrigger>
                <SelectContent>{LANGUAGES.map((l) => <SelectItem key={l.code} value={l.code}>{l.native} · {l.name} ({voiceCaps(l.code).stt})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Engine</Label>
              <Select value={engineId} onValueChange={(v: string) => setEngineId(v)}>
                <SelectTrigger data-testid="lab-engine-select"><SelectValue>{(v) => ENGINES.find((x) => x[0] === v)?.[1] ?? (v as string)}</SelectValue></SelectTrigger>
                <SelectContent>{ENGINES.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Category</Label>
              <Select value={category} onValueChange={(v: string) => setCategory(v)}>
                <SelectTrigger data-testid="lab-category-select"><SelectValue /></SelectTrigger>
                <SelectContent>{CATS.map((c) => <SelectItem key={c} value={c}>{c.replace("_", " ")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Environment</Label>
              <Select value={environment} onValueChange={(v: string) => setEnvironment(v)}>
                <SelectTrigger data-testid="lab-environment-select"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="quiet">quiet</SelectItem><SelectItem value="noisy">noisy</SelectItem></SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1"><Label htmlFor="lab-ref">Reference sentence (what the tester will say)</Label>
            <Input id="lab-ref" className="script-native" value={reference} onChange={(e) => setReference(e.target.value)} data-testid="lab-reference-input" />
          </div>
          <div className="space-y-1"><Label htmlFor="lab-spk">Speaker (optional, no names)</Label>
            <Input id="lab-spk" value={speakerDesc} onChange={(e) => setSpeakerDesc(e.target.value)} placeholder="e.g. female, 60+, Surat accent" data-testid="lab-speaker-input" />
          </div>
          <div className="flex items-center gap-3">
            {!recording
              ? <Button data-testid="lab-record-button" disabled={busy || !reference.trim()} onClick={() => void start()} className="bg-[#08AFA0] hover:bg-[#07998B]"><Mic className="me-1 h-4 w-4" /> Record &amp; score</Button>
              : <Button data-testid="lab-stop-button" onClick={() => void stop()} className="bg-[#E5484D]"><Square className="me-1 h-4 w-4" /> Stop</Button>}
            {busy && <span className="text-sm text-[#718096]">Transcribing…</span>}
            {recording && <span className="animate-pulse text-sm text-[#E5484D]">● Recording — stops automatically after you finish</span>}
          </div>
          {last && (
            <div className="rounded-xl bg-[#F8FAFC] p-4 text-sm" data-testid="lab-last-result">
              <p className="text-[#718096]">Heard ({last.engine}, {last.latency_ms} ms):</p>
              <p className="script-native font-medium text-[#092957]">{last.hypothesis || "— nothing —"}</p>
              <p className="mt-2">WER <b data-testid="lab-last-wer">{pct(last.wer)}</b> · CER <b>{pct(last.cer)}</b></p>
            </div>
          )}
          <div className="flex items-center gap-2 border-t border-[#EDF2F7] pt-3">
            <Button size="sm" variant="outline" data-testid="lab-tts-preview" onClick={() => void speaker.announce(reference, lang)}><Volume2 className="me-1 h-4 w-4" /> Hear it (TTS)</Button>
            <span className="text-xs text-[#718096]">Rate naturalness:</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <Button key={n} size="sm" variant="ghost" data-testid={`lab-rate-${n}`} onClick={() => rate.mutate({ language: lang, engine: `tts:${speaker.lastEngine || "browser"}`,
                reference, hypothesis: reference, latency_ms: 0, category: "tts", environment, speaker: speakerDesc, detected_ok: null, naturalness: n })}>{n}</Button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5" data-testid="lab-summary">
          <p className="font-heading font-semibold text-[#092957]">Results by language</p>
          <p className="text-xs text-[#718096]">A language is marked as passing only with ≥{summary?.min_samples ?? 10} samples and average WER ≤ {pct(summary?.threshold_wer ?? 0.25)}.</p>
          <Table>
            <TableHeader><TableRow><TableHead>Language</TableHead><TableHead>Engine</TableHead><TableHead>n</TableHead><TableHead>WER</TableHead><TableHead>CER</TableHead><TableHead>ms</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {(summary?.rows ?? []).map((r) => (
                <TableRow key={`${r.language}-${r.engine}`}>
                  <TableCell>{findLanguage(r.language)?.name ?? r.language}</TableCell>
                  <TableCell className="text-xs">{r.engine}</TableCell>
                  <TableCell>{r.samples}</TableCell>
                  <TableCell>{pct(r.avg_wer)}</TableCell>
                  <TableCell>{pct(r.avg_cer)}</TableCell>
                  <TableCell>{r.avg_latency_ms}</TableCell>
                  <TableCell>{r.avg_naturalness ? <Badge variant="outline">★ {r.avg_naturalness}</Badge> : r.passes ? <Badge className="bg-[#D1FAE5] text-[#065F46]">Pass</Badge> : <Badge variant="outline">Not yet</Badge>}</TableCell>
                </TableRow>
              ))}
              {!summary?.rows.length && <TableRow><TableCell colSpan={7} className="py-6 text-center text-sm text-[#718096]">No tests recorded yet</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E2E8F0] bg-white" data-testid="model-catalog">
        <p className="border-b border-[#EDF2F7] p-4 font-heading font-semibold text-[#092957]">Speech engines — installed &amp; evaluated</p>
        <Table>
          <TableHeader><TableRow><TableHead>Engine</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Cost</TableHead><TableHead>License</TableHead><TableHead>GPU / RAM</TableHead><TableHead>Offline</TableHead><TableHead>Languages</TableHead></TableRow></TableHeader>
          <TableBody>
            {catalog.map((m) => (
              <TableRow key={m.id} data-testid={`catalog-row-${m.id}`}>
                <TableCell className="font-medium">{m.name}</TableCell>
                <TableCell className="uppercase text-xs">{m.kind}</TableCell>
                <TableCell>{m.installed ? <Badge className="bg-[#D1FAE5] text-[#065F46]">Active</Badge> : <Badge variant="outline" title={m.status}>{m.status.startsWith("Evaluated") ? "Evaluated only" : "Unavailable"}</Badge>}</TableCell>
                <TableCell className="text-xs">{m.cost}{m.api_key ? " · key" : ""}</TableCell>
                <TableCell className="text-xs">{m.license}</TableCell>
                <TableCell className="text-xs">{m.gpu} · {m.ram}</TableCell>
                <TableCell className="text-xs">{m.offline ? "Yes" : "No"}</TableCell>
                <TableCell className="text-xs">{m.languages}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {tests.length > 0 && (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white">
          <p className="border-b border-[#EDF2F7] p-4 font-heading font-semibold text-[#092957]">Recent test runs</p>
          <Table>
            <TableHeader><TableRow><TableHead>Lang</TableHead><TableHead>Engine</TableHead><TableHead>Reference</TableHead><TableHead>Heard</TableHead><TableHead>WER</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {tests.slice(0, 30).map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.language}</TableCell><TableCell className="text-xs">{r.engine}</TableCell>
                  <TableCell className="script-native max-w-56 truncate text-xs">{r.reference}</TableCell>
                  <TableCell className="script-native max-w-56 truncate text-xs">{r.hypothesis}</TableCell>
                  <TableCell>{r.naturalness ? `★${r.naturalness}` : pct(r.wer)}</TableCell>
                  <TableCell><Button size="icon-sm" variant="ghost" aria-label="Delete test" data-testid={`lab-delete-${r.id}`} onClick={() => del.mutate(r.id)}><Trash2 className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
