// Public tracker: look up today's tokens by mobile number — no login needed.

import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, SearchX, Smartphone } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, StatusBadge } from "@/components/bits";
import { useLang } from "@/i18n";
import { apiGet } from "@/lib/api";
import { num, waitLabel } from "@/lib/format";
import type { TrackItem } from "@/lib/types";

export default function Track() {
  const { t, lang } = useLang();
  const [phone, setPhone] = useState("");
  const [query, setQuery] = useState("");

  const { data, isFetching, isError } = useQuery({
    queryKey: ["track", query],
    queryFn: () => apiGet<TrackItem[]>(`/appointments?phone=${encodeURIComponent(query)}`),
    enabled: query.length === 10,
    retry: false,
  });

  return (
    <div className="hero-gradient min-h-svh px-4 py-10" data-testid="track-page">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between">
          <Logo size={44} />
          <Link to="/" className="text-sm font-medium text-[#123B78] hover:underline">← {t("back")}</Link>
        </div>

        <div className="glass mt-8 rounded-3xl border border-[#E2E8F0] bg-white/85 p-8 shadow-xl">
          <h1 className="font-heading text-2xl font-bold text-[#092957]">{t("trackTitle")}</h1>
          <p className="mt-1 text-sm text-[#718096]">{t("trackSub")}</p>
          <form
            className="mt-5 flex gap-3"
            onSubmit={(e) => { e.preventDefault(); setQuery(phone.replace(/\D/g, "").slice(-10)); }}
          >
            <div className="flex-1 space-y-1">
              <Label htmlFor="track-phone" className="sr-only">{t("phoneLabel")}</Label>
              <Input
                id="track-phone"
                data-testid="track-phone-input"
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="98XXXXXXXX"
              />
            </div>
            <Button type="submit" data-testid="track-find-button" className="rounded-xl bg-[#123B78] hover:bg-[#092957]">
              <Smartphone className="mr-2 h-4 w-4" /> {t("trackBtn")}
            </Button>
          </form>
        </div>

        <div className="mt-6 space-y-4" data-testid="track-results">
          {query.length === 10 && isFetching && <div className="skeleton h-24 rounded-2xl" />}
          {query.length === 10 && !isFetching && isError && (
            <EmptyState icon={SearchX} title={t("errorGeneric")} />
          )}
          {query.length === 10 && !isFetching && !isError && (data ?? []).length === 0 && (
            <EmptyState icon={SearchX} title={t("trackNone")} />
          )}
          {(data ?? []).map((item) => (
            <Link
              key={item.appointment_id}
              to={`/token/${item.appointment_id}`}
              data-testid={`track-result-${item.token_label}`}
              className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
            >
              <div>
                <p className="font-heading text-2xl font-bold text-[#123B78]">{item.token_label}</p>
                <p className="text-sm text-[#505F79]">{item.doctor_name}</p>
                <div className="mt-2"><StatusBadge status={item.status} /></div>
              </div>
              <div className="text-right text-sm text-[#718096]">
                {item.position && <p>{t("queuePosition")}: <b className="text-[#092957]">{num(item.position, lang.code)}</b></p>}
                <p>{t("estWait")}: <b className="text-[#092957]">{waitLabel(item.est_wait_mins, lang.code)}</b></p>
                <ArrowRight className="ml-auto mt-2 h-4 w-4 text-[#08AFA0]" />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
