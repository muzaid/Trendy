"use client";

import { AD_OBJECTIVE_LABEL, AD_OBJECTIVES, COUNTRIES, formatMoney, getCountry, WEEKDAYS } from "@vybe/domain";
import clsx from "clsx";
import { BadgeDollarSign, ExternalLink, Pause, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { CountryList, CountryName } from "@/components/i18n/country";

interface Campaign {
  id: string; name: string; objective: keyof typeof AD_OBJECTIVE_LABEL; currency: string; budgetMinor: number; spentMinor: number; startAt: string; endAt: string;
  countries: string[]; minAge: number; status: string; reviewNote: string | null; impressions: number; clicks: number; ctr: number | null; dailyBudgetMinor: number; cpmMinor: number;
  video: { id: string; caption: string; posterUrl: string | null } | null; daily: { day: string; impressions: number; clicks: number; spentMinor: number }[];
  // X5
  formatLabel: string; ctaLabel: string; interests: string[]; schedule: { days: number[]; startHour: number; endHour: number; timeZone: string } | null; attributionDays: number;
  smart: boolean; estimate: { impressionsMax: number; audience: string } | null; conversions: number; conversionValueMinor: number;
  metrics: { ctr: number | null; conversionRate: number | null; costPerConversionMinor: number | null };
}
export interface AdsData { data: Campaign[]; eligibility: { verified: boolean; restrictedCategory: boolean; active: boolean }; cpm: Record<string, number>; billing: string }

const STATUS: Record<string, { label: string; tone: "info" | "success" | "warning" | "danger" | "neutral" }> = {
  in_review: { label: "In review", tone: "info" }, active: { label: "Delivering", tone: "success" }, paused: { label: "Paused", tone: "warning" },
  rejected: { label: "Rejected", tone: "danger" }, completed: { label: "Completed", tone: "neutral" },
};
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function StudioAds({ businessId, data, videos, verificationStatus, canRequestVerification, smart }: {
  businessId: string; data: AdsData; videos: { id: string; caption: string; posterUrl: string | null }[];
  verificationStatus: string; canRequestVerification: boolean; smart: boolean;
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const now = new Date();
  const [f, setF] = useState({ name: "", objective: "views", videoId: videos[0]?.id ?? "", currency: "USD", budget: "50", start: local(now), end: local(new Date(now.getTime() + 7 * 86_400_000)), countries: [] as string[], minAge: "18" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const eligible = data.eligibility.verified && !data.eligibility.restrictedCategory && data.eligibility.active;
  const cpm = data.cpm[f.currency] ?? 500;
  const budgetMinor = Math.round(Number(f.budget || 0) * 100);
  const impressions = budgetMinor > 0 ? Math.floor((budgetMinor / cpm) * 1000) : 0;

  async function create() {
    setBusy("create"); setErrors({});
    try {
      await api(`/businesses/${businessId}/ads`, { method: "POST", body: { name: f.name, objective: f.objective, videoId: f.videoId, currency: f.currency, budget: f.budget, startAt: new Date(f.start).toISOString(), endAt: new Date(f.end).toISOString(), countries: f.countries, minAge: Number(f.minAge) } });
      toast("success", tr("Submitted for review — we'll notify you"));
      setF({ ...f, name: "" });
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) { const fe = e.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast("error", e.message); }
    } finally { setBusy(null); }
  }
  async function toggle(c: Campaign) {
    setBusy(c.id);
    try { await api(`/ads/${c.id}/${c.status === "active" ? "pause" : "resume"}`, { method: "POST" }); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <Alert kind="info" title={tr("Billing isn't connected yet")}><Tr>{"Spend is calculated and shown here and on your Billing statements, but nothing is charged until a payment provider is connected. Pricing in this version: a fixed rate per 1,000 impressions."}</Tr></Alert>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[420px_1fr]">
        <Panel title={tr("New campaign")}>
          {!eligible ? (
            <div className="space-y-3 text-sm text-ink-700">
              {!data.eligibility.verified && <p><Tr>{"Only businesses with a current"}</Tr>{" "}<strong><Tr>{"registered business"}</Tr></strong>{" "}<Tr>{"check can advertise, so people know who's paying."}</Tr>{" "}<Tr>{verificationStatus === "pending" ? "Your verification request is being reviewed." : ""}</Tr></p>}
              {data.eligibility.restrictedCategory && <p><Tr>{"Businesses in restricted categories can't run ads yet."}</Tr></p>}
              {!data.eligibility.active && <p><Tr>{"Your business is restricted, so it can't advertise."}</Tr></p>}
              {!data.eligibility.verified && canRequestVerification && (
                <ButtonLink href={`/studio/${businessId}/verification`} variant="primary"><Tr>{"Go to verification"}</Tr></ButtonLink>
              )}
            </div>
          ) : videos.length === 0 ? <p className="text-sm text-ink-600"><Tr>{"Publish a public video first — ads promote one of your videos."}</Tr></p> : smart ? (
            <div className="space-y-3 text-sm text-ink-700">
              <p><Tr>{"The campaign builder walks you through a goal, your video and button, who should see it, when, and the budget. You'll see labelled estimates and confirm the amount before anything is submitted for review."}</Tr></p>
              <ButtonLink href={`/studio/${businessId}/ads/new`} icon={<Plus className="size-4" aria-hidden />}><Tr>{"Create a campaign"}</Tr></ButtonLink>
            </div>
          ) : (
            <div className="space-y-4">
              <Field tone="light" label={tr("Campaign name")} error={errors.name}>{(p) => <Input {...p} tone="light" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} />}</Field>
              <Field tone="light" label={tr("Goal")}>{(p) => <Select {...p} tone="light" value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })}>{AD_OBJECTIVES.map((o) => <option key={o} value={o}><Tr>{String(AD_OBJECTIVE_LABEL[o] ?? "")}</Tr></option>)}</Select>}</Field>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Video to promote"}</Tr></legend>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {videos.map((v) => (
                    <button type="button" key={v.id} onClick={() => setF({ ...f, videoId: v.id })} aria-pressed={f.videoId === v.id} title={v.caption}
                      className={clsx("h-28 w-16 shrink-0 overflow-hidden rounded-xl ring-2", f.videoId === v.id ? "ring-ink-950" : "ring-transparent opacity-70 hover:opacity-100")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {v.posterUrl && <img src={v.posterUrl} alt={v.caption} className="size-full object-cover" />}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-[1fr_110px] gap-3">
                <Field tone="light" label={tr("Total budget")} error={errors.budget}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} />}</Field>
                <Field tone="light" label={tr("Currency")}>{(p) => <Select {...p} tone="light" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{Object.keys(data.cpm).map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
              </div>
              <p className="text-xs text-ink-500">≈ {impressions.toLocaleString("en")}{" "}<Tr>{"impressions at"}</Tr>{" "}{formatMoney(cpm, f.currency)}{" "}<Tr>{"per 1,000. Spend is spread evenly across the days."}</Tr></p>
              <div className="grid grid-cols-2 gap-3">
                <Field tone="light" label={tr("Starts")} error={errors.startAt}>{(p) => <Input {...p} tone="light" type="datetime-local" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />}</Field>
                <Field tone="light" label={tr("Ends")} error={errors.endAt}>{(p) => <Input {...p} tone="light" type="datetime-local" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />}</Field>
              </div>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Countries"}</Tr>{" "}{errors.countries && <span className="text-danger-500">— {errors.countries}</span>}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {COUNTRIES.map((c) => {
                    const on = f.countries.includes(c.code);
                    return <button type="button" key={c.code} aria-pressed={on} onClick={() => setF({ ...f, countries: on ? f.countries.filter((x) => x !== c.code) : [...f.countries, c.code] })}
                      className={clsx("rounded-full px-3 py-1 text-sm ring-1", on ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}>{c.name}</button>;
                  })}
                </div>
              </fieldset>
              <Field tone="light" label={tr("Minimum age")} hint={tr("Ads are never shown to anyone under 18.")}>{(p) => <Select {...p} tone="light" value={f.minAge} onChange={(e) => setF({ ...f, minAge: e.target.value })}>{[18, 21, 25, 30].map((a) => <option key={a} value={a}>{a}+</option>)}</Select>}</Field>
              <Button className="w-full" loading={busy === "create"} disabled={f.name.trim().length < 3 || !f.videoId || !f.countries.length} onClick={create}><Tr>{"Submit for review"}</Tr></Button>
            </div>
          )}
        </Panel>
        <Panel title={tr("Campaigns")} action={<Link href="/ads/library" target="_blank" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-700 underline"><Tr>{"Public ad library"}</Tr>{" "}<ExternalLink className="size-3.5" aria-hidden /></Link>}>
          {data.data.length === 0 ? <EmptyState icon={<BadgeDollarSign className="size-6" aria-hidden />} title={tr("No campaigns yet")} /> : (
            <ul className="space-y-4">
              {data.data.map((c) => {
                const max = Math.max(1, ...c.daily.map((d) => d.impressions));
                return (
                  <li key={c.id} className="rounded-2xl p-4 ring-1 ring-ink-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink-950">{c.name}</p>
                      <Badge tone={STATUS[c.status]?.tone ?? "neutral"}>{STATUS[c.status]?.label ?? c.status}</Badge>
                      <span className="text-xs text-ink-500"><Tr>{String(AD_OBJECTIVE_LABEL[c.objective] ?? "")}</Tr> · <CountryList codes={c.countries} /> · {c.minAge}+</span>
                      {(c.status === "active" || c.status === "paused") && (
                        <Button size="sm" variant="outline-light" className="ms-auto" loading={busy === c.id} icon={c.status === "active" ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />} onClick={() => toggle(c)}>
                          <Tr>{c.status === "active" ? "Pause" : "Resume"}</Tr>
                        </Button>
                      )}
                    </div>
                    {c.reviewNote && <p className="mt-1 text-sm text-ink-600"><Tr>{"Review note:"}</Tr>{" "}{c.reviewNote}</p>}
                    {c.smart && (
                      <p className="mt-1 text-xs text-ink-500">
                        {c.formatLabel} · “{c.ctaLabel}”{c.interests.length > 0 && <>{" "}<Tr>{"· Interests:"}</Tr>{" "}{c.interests.join(", ")}</>}
                        {c.schedule && <> · {c.schedule.days.map((d) => WEEKDAYS[d]).join(", ")} {String(c.schedule.startHour).padStart(2, "0")}:00–{String(c.schedule.endHour).padStart(2, "0")}:00 ({c.schedule.timeZone})</>}
                      </p>
                    )}
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                      {[["Spent", `${formatMoney(c.spentMinor, c.currency)} of ${formatMoney(c.budgetMinor, c.currency)}`], ["Impressions", c.impressions.toLocaleString("en")], ["Clicks", c.clicks.toLocaleString("en")], ["CTR", c.ctr != null ? `${c.ctr}%` : "—"], ["Daily cap", formatMoney(c.dailyBudgetMinor, c.currency)],
                        ...(c.objective === "conversions" ? [["Reported purchases", c.conversions.toLocaleString("en")], ["Reported value", formatMoney(c.conversionValueMinor, c.currency)], ["Cost per purchase", c.metrics.costPerConversionMinor != null ? formatMoney(c.metrics.costPerConversionMinor, c.currency) : "—"], ["Purchase rate", c.metrics.conversionRate != null ? `${c.metrics.conversionRate}%` : "—"]] : [])].map(([k, v]) => (
                        <div key={k}><dt className="text-xs text-ink-500"><Tr>{k}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums">{v}</dd></div>
                      ))}
                    </dl>
                    {c.daily.length > 0 && (
                      <div className="mt-3 flex h-12 items-end gap-1" role="img" aria-label={`Daily impressions: ${c.daily.map((d) => `${d.day} ${d.impressions}`).join(", ")}`}>
                        {c.daily.map((d, i) => <div key={d.day} title={`${d.day}: ${d.impressions} impressions`} className="flex-1 rounded-t" style={{ height: `${Math.max(6, (d.impressions / max) * 100)}%`, background: i === c.daily.length - 1 ? "#2a78d6" : "#a1a7c3" }} />)}
                      </div>
                    )}
                    {c.estimate && <p className="mt-2 text-xs text-ink-500"><Tr>{"At launch we estimated up to"}</Tr>{" "}{c.estimate.impressionsMax.toLocaleString("en")}{" "}<Tr>{"impressions and an audience of"}</Tr>{" "}{c.estimate.audience.toLowerCase()}{" "}<Tr>{"(an estimate, not a guarantee)."}</Tr></p>}
                    <p className="mt-2 text-xs text-ink-500"><LocalTime iso={c.startAt} style="date" /> → <LocalTime iso={c.endAt} style="date" />{c.video && <> · <Link href={`/v/${c.video.id}`} className="underline"><Tr>{"creative"}</Tr></Link></>}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
