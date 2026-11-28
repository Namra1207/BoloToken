// Native-speaker translation review: every phrase for every language, side by side with
// English. Saving stores an override that patients see immediately; "Revert" restores bundled.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, RotateCcw, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiDelete, apiGet, apiPut } from "@/lib/api";
import { LANGUAGES, findLanguage } from "@/i18n/languages";
import { translations } from "@/i18n/translations";
import { extraTranslations } from "@/i18n/extra";
import type { TranslationIn, TranslationOverride } from "@/lib/types";
import { speaker } from "@/voice/tts";
import { errMsg } from "./MasterControls";

const EN = { ...translations.en, ...extraTranslations.en };
const ASSISTANT_KEYS = new Set(["assistantWelcome", "assistantWelcomeSub", "whichDoctor", "confirmDoctor", "didYouMean", "doctorNotFound",
  "askName", "askPhone", "phoneInvalid", "phoneReadback", "reviewTitle", "confirmBooking", "bookingDone", "cancelledOk", "engineError",
  "familyOffer", "familyWhichDoctor", "familyDone", "tvCall", "yes", "no"]);

type Filter = "assistant" | "missing" | "all" | "edited";

export function TranslationReview() {
  const qc = useQueryClient();
  const [lang, setLang] = useState("hi");
  const [filter, setFilter] = useState<Filter>("assistant");
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const { data: overrides = [] } = useQuery({
    queryKey: ["admin-translations", lang],
    queryFn: () => apiGet<TranslationOverride[]>(`/admin/translations?language=${lang}`),
  });
  const edited = useMemo(() => Object.fromEntries(overrides.map((o) => [o.key, o])), [overrides]);
  const bundled = { ...(extraTranslations[lang] ?? {}), ...(translations[lang] ?? {}) };
  const done = () => { void qc.invalidateQueries({ queryKey: ["admin-translations", lang] }); void qc.invalidateQueries({ queryKey: ["i18n-overrides"] }); };

  const save = useMutation({
    mutationFn: (body: TranslationIn) => apiPut<TranslationOverride>("/admin/translations", body),
    onSuccess: (o) => { toast.success(`Saved "${o.key}"`); setDrafts((d) => { const n = { ...d }; delete n[o.key]; return n; }); done(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const revert = useMutation({
    mutationFn: (key: string) => apiDelete(`/admin/translations/${lang}/${encodeURIComponent(key)}`),
    onSuccess: () => { toast.success("Reverted to bundled phrase"); done(); },
  });

  const keys = Object.keys(EN).filter((k) => {
    const missing = !bundled[k] && !edited[k];
    if (filter === "assistant" && !ASSISTANT_KEYS.has(k)) return false;
    if (filter === "missing" && !missing) return false;
    if (filter === "edited" && !edited[k]) return false;
    return !q || k.toLowerCase().includes(q.toLowerCase()) || EN[k].toLowerCase().includes(q.toLowerCase());
  });
  const missingCount = Object.keys(EN).filter((k) => !bundled[k] && !edited[k]).length;
  const l = findLanguage(lang);

  return (
    <div className="space-y-4" data-testid="translation-review">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={lang} onValueChange={(v: string) => { setLang(v); setDrafts({}); }}>
          <SelectTrigger className="w-60" data-testid="translation-language-select"><SelectValue>{(v) => { const x = findLanguage(v as string); return x ? `${x.native} · ${x.name}` : v as string; }}</SelectValue></SelectTrigger>
          <SelectContent>{LANGUAGES.filter((x) => x.code !== "en").map((x) => <SelectItem key={x.code} value={x.code}>{x.native} · {x.name}</SelectItem>)}</SelectContent>
        </Select>
        <div className="flex gap-1 rounded-xl bg-[#F1F5F9] p-1">
          {(["assistant", "missing", "edited", "all"] as Filter[]).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} data-testid={`translation-filter-${f}`}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${filter === f ? "bg-white text-[#092957] shadow-xs" : "text-[#64748B]"}`}>
              {f === "assistant" ? "Assistant phrases" : f}{f === "missing" ? ` (${missingCount})` : f === "edited" ? ` (${overrides.length})` : ""}
            </button>
          ))}
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search phrases" className="w-56" data-testid="translation-search" />
      </div>
      <p className="text-xs text-[#718096]">Missing phrases currently fall back to English for {l?.name}. Corrections go live for patients immediately; every change is audited.</p>
      <div className="space-y-2">
        {keys.map((k) => {
          const current = edited[k]?.value ?? bundled[k] ?? "";
          const draft = drafts[k] ?? current;
          const dirty = draft.trim() !== current.trim() && draft.trim() !== "";
          return (
            <div key={k} className="grid gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 lg:grid-cols-[200px_1fr_1fr_auto]" data-testid={`translation-row-${k}`}>
              <div>
                <p className="font-mono text-xs text-[#123B78]">{k}</p>
                {edited[k] ? <Badge className="mt-1 bg-[#E6FFFA] text-[#067A70]">Reviewed by {edited[k].updated_by}</Badge>
                  : bundled[k] ? <Badge variant="outline" className="mt-1">Bundled</Badge> : <Badge className="mt-1 bg-[#FEF3C7] text-[#92400E]">Missing</Badge>}
              </div>
              <p className="text-sm text-[#505F79]">{EN[k]}</p>
              <Textarea dir={l?.rtl ? "rtl" : "ltr"} value={draft} rows={2} className="script-native min-h-0 text-sm" data-testid={`translation-input-${k}`}
                placeholder={`Write in ${l?.name}…`} onChange={(e) => setDrafts({ ...drafts, [k]: e.target.value })} />
              <div className="flex items-start gap-1">
                <Button size="icon-sm" variant="ghost" aria-label="Listen" data-testid={`translation-listen-${k}`} onClick={() => void speaker.announce(draft || EN[k], draft ? lang : "en")}><Volume2 className="h-4 w-4" /></Button>
                <Button size="icon-sm" disabled={!dirty || save.isPending} aria-label="Save" data-testid={`translation-save-${k}`} className="bg-[#123B78]"
                  onClick={() => save.mutate({ language: lang, key: k, value: draft })}><Check className="h-4 w-4" /></Button>
                {edited[k] && <Button size="icon-sm" variant="ghost" aria-label="Revert" data-testid={`translation-revert-${k}`} onClick={() => revert.mutate(k)}><RotateCcw className="h-4 w-4" /></Button>}
              </div>
            </div>
          );
        })}
        {!keys.length && <p className="py-8 text-center text-sm text-[#718096]">Nothing here — try another filter.</p>}
      </div>
    </div>
  );
}
