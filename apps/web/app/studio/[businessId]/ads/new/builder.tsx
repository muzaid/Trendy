"use client";

import { AD_FORMAT_LABEL, COUNTRIES, formatMoney, getCountry, WEEKDAYS, type AdFormat } from "@vybe/domain";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Info, Rocket, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { BuilderData, CampaignEstimate, CampaignSchedule } from "@/lib/x5-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useCountryName } from "@/components/i18n/provider";

const STEPS = ["Goal", "Creative", "Audience", "Budget & schedule", "Review & launch"] as const;
/** Which step owns each field, so server errors send people back to the right place. */
const FIELD_STEP: Record<string, number> = {
  name: 0, objective: 0, videoId: 1, format: 1, productId: 1, competitionId: 1, cta: 1,
  countries: 2, minAge: 2, interests: 2, budget: 3, currency: 3, startAt: 3, endAt: 3, schedule: 3, "schedule.endHour": 3, "schedule.days": 3, attributionDays: 3,
};
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "UTC"; } };
const zones = () => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return ["UTC"]; } };
const hourLabel = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;

interface Video { id: string; caption: string; posterUrl: string | null }

export function CampaignBuilder({ businessId, businessName, data, videos }: { businessId: string; businessName: string; data: BuilderData; videos: Video[] }) {
  const tr = useTr();
  const countryLabel = useCountryName();
  const router = useRouter();
  const toast = useToast();
  const now = useMemo(() => new Date(), []);
  const firstGoal = data.goals.find((g) => g.available)?.key ?? "views";
  const [step, setStep] = useState(0);
  const [requestId] = useState(() => crypto.randomUUID());
  const [f, setF] = useState({
    name: "", objective: firstGoal as string, format: "video" as AdFormat, cta: data.goals.find((g) => g.key === firstGoal)?.ctas[0]?.key ?? "learn_more",
    videoId: videos[0]?.id ?? "", productId: "", competitionId: "", currency: "USD", budget: "50",
    start: local(now), end: local(new Date(now.getTime() + 7 * 86_400_000)), countries: [] as string[], minAge: 18, interests: [] as string[],
    scheduled: false, days: [1, 2, 3, 4, 5] as number[], startHour: 9, endHour: 21, timeZone: browserZone(), attributionDays: 7,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [estimate, setEstimate] = useState<CampaignEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [launching, setLaunching] = useState(false);

  const goal = data.goals.find((g) => g.key === f.objective)!;
  const needsProduct = goal.destination === "product" || f.format === "product_video";
  const product = data.products.find((p) => p.id === f.productId) ?? null;
  const competition = data.competitions.find((c) => c.id === f.competitionId) ?? null;
  const video = videos.find((v) => v.id === f.videoId) ?? null;
  const cpm = data.cpm[f.currency] ?? 500;
  const budgetMinor = Math.round(Number(f.budget || 0) * 100);
  const ctaLabel = goal.ctas.find((c) => c.key === f.cta)?.label ?? "Learn more";
  const eligible = data.eligibility.verified && !data.eligibility.restrictedCategory && data.eligibility.active;
  // Products shown for this goal: purchases need a checkout link; "Book now" needs a service.
  const productChoices = data.products.filter((p) => (f.objective !== "conversions" || p.hasCheckout || p.kind === "service") && (f.cta !== "book_now" || p.kind === "service"));

  const schedule: CampaignSchedule | null = f.scheduled ? { days: f.days, startHour: f.startHour, endHour: f.endHour, timeZone: f.timeZone } : null;
  const draft = {
    name: f.name.trim(), objective: f.objective, format: f.format, cta: f.cta, videoId: f.videoId, productId: needsProduct ? f.productId || null : null,
    competitionId: goal.destination === "competition" ? f.competitionId || null : null, currency: f.currency, budget: f.budget.trim(),
    startAt: new Date(f.start).toISOString(), endAt: new Date(f.end).toISOString(), countries: f.countries, minAge: f.minAge, interests: f.interests,
    schedule, attributionDays: f.attributionDays,
  };

  function applyErrors(e: unknown) {
    if (!(e instanceof ApiError)) { toast("error", tr("Something went wrong. Try again.")); return; }
    const fe = Object.fromEntries(Object.entries(e.fieldErrors()).map(([k, v]) => [k.replace(/^draft\./, ""), v]));
    setErrors(fe);
    const steps = Object.keys(fe).map((k) => FIELD_STEP[k] ?? FIELD_STEP[k.split(".")[0]!] ?? 4);
    if (steps.length) setStep(Math.min(...steps));
    toast("error", e.message);
  }

  async function runEstimate() {
    setEstimating(true); setErrors({});
    try {
      const r = await api<{ estimate: CampaignEstimate }>(`/businesses/${businessId}/campaign-estimate`, { method: "POST", body: draft });
      setEstimate(r.estimate);
      return true;
    } catch (e) { setEstimate(null); applyErrors(e); return false; } finally { setEstimating(false); }
  }

  // Entering the review step checks everything on the server and fetches the estimate.
  useEffect(() => { if (step === 4) { setConfirmed(false); void runEstimate(); } }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  async function launch() {
    setLaunching(true);
    try {
      await api(`/businesses/${businessId}/campaigns`, { method: "POST", body: { draft, confirm: { budget: draft.budget, currency: f.currency, accepted: true }, requestId } });
      toast("success", tr("Submitted for review. We'll notify you when it's approved."));
      router.push(`/studio/${businessId}/ads`);
      router.refresh();
    } catch (e) { applyErrors(e); } finally { setLaunching(false); }
  }

  const stepValid = [
    f.name.trim().length >= 3 && goal.available,
    !!f.videoId && (!needsProduct || !!f.productId) && (goal.destination !== "competition" || !!f.competitionId),
    f.countries.length > 0,
    budgetMinor > 0 && !!f.start && !!f.end && (!f.scheduled || (f.days.length > 0 && f.endHour > f.startHour)),
    true,
  ];

  if (!eligible) {
    return (
      <Panel title={tr("You can't advertise yet")}>
        <div className="space-y-3 text-sm text-ink-700">
          {!data.eligibility.verified && <p><Tr>{"Only verified businesses can advertise, so people know who's paying."}</Tr></p>}
          {data.eligibility.restrictedCategory && <p><Tr>{"Businesses in restricted categories can't run ads yet."}</Tr></p>}
          {!data.eligibility.active && <p><Tr>{"Your business is restricted, so it can't advertise."}</Tr></p>}
          <ButtonLink href={`/studio/${businessId}/verification`} variant="primary"><Tr>{"Go to verification"}</Tr></ButtonLink>
        </div>
      </Panel>
    );
  }
  if (!videos.length) return <Panel title={tr("Publish a video first")}><p className="text-sm text-ink-600"><Tr>{"Ads promote one of your published, public videos."}</Tr></p></Panel>;

  const err = (k: string) => errors[k];
  return (
    <div className="space-y-6">
      <Alert kind="info" title={tr("Billing isn't connected yet")}><Tr>{"Spend is calculated and shown on your Billing statements, but nothing is charged until a payment provider is connected. Every campaign is reviewed by VYBE before it runs."}</Tr></Alert>
      <nav aria-label={tr("Campaign steps")}>
        <ol className="flex flex-wrap gap-2">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => i <= step || stepValid.slice(0, i).every(Boolean) ? setStep(i) : undefined} aria-current={step === i ? "step" : undefined}
                disabled={i > step && !stepValid.slice(0, i).every(Boolean)}
                className={clsx("inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 disabled:cursor-not-allowed disabled:opacity-60", step === i ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}>
                <span className={clsx("grid size-5 place-items-center rounded-full text-xs", i < step ? "bg-success-500 text-ink-950" : step === i ? "bg-white text-ink-950" : "bg-ink-100 text-ink-700")}>{i < step ? <Check className="size-3" aria-hidden /> : i + 1}</span>{s}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_320px]">
        <Panel title={STEPS[step]}>
          {step === 0 && (
            <div className="space-y-4">
              <Field tone="light" label={tr("Campaign name")} error={err("name")} hint={tr("Only your team sees this.")}>{(p) => <Input {...p} tone="light" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink-800"><Tr>{"What do you want from this campaign?"}</Tr>{" "}{err("objective") && <span className="text-danger-600">— {err("objective")}</span>}</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {data.goals.map((g) => (
                    <label key={g.key} className={clsx("flex gap-3 rounded-2xl p-3 ring-1", !g.available ? "cursor-not-allowed bg-ink-50 ring-ink-100" : f.objective === g.key ? "cursor-pointer bg-ink-950 text-white ring-ink-950" : "cursor-pointer bg-white ring-ink-200 hover:bg-ink-50")}>
                      <input type="radio" name="goal" className="mt-1" checked={f.objective === g.key} disabled={!g.available}
                        onChange={() => setF({ ...f, objective: g.key, cta: g.ctas[0]!.key, productId: "", competitionId: "", format: g.destination === "product" ? f.format : "video" })} />
                      <span>
                        <span className="block font-semibold"><Tr>{String(g.label ?? "")}</Tr></span>
                        <span className={clsx("block text-sm", f.objective === g.key && g.available ? "text-white/80" : "text-ink-600")}>{g.available ? g.help : g.unavailableReason}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {f.objective === "conversions" && <p className="flex gap-2 text-sm text-ink-600"><Info className="mt-0.5 size-4 shrink-0" aria-hidden /><Tr>{"Your store reports each purchase to VYBE with a signed postback that includes the click id from the ad. Without that, no purchases are counted."}</Tr>{" "}<Link href={`/studio/${businessId}/conversions`} className="font-semibold underline"><Tr>{"How it works"}</Tr></Link></p>}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Video to promote"}</Tr>{" "}{err("videoId") && <span className="text-danger-600">— {err("videoId")}</span>}</legend>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {videos.map((v) => (
                    <button type="button" key={v.id} onClick={() => setF({ ...f, videoId: v.id })} aria-pressed={f.videoId === v.id} aria-label={tr(v.caption || "Video")}
                      className={clsx("h-28 w-16 shrink-0 overflow-hidden rounded-xl bg-ink-100 ring-2", f.videoId === v.id ? "ring-ink-950" : "ring-transparent opacity-70 hover:opacity-100")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {v.posterUrl && <img src={v.posterUrl} alt="" className="size-full object-cover" />}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field tone="light" label={tr("Format")} error={err("format")}>{(p) => (
                  <Select {...p} tone="light" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as AdFormat })}>
                    {(["video", "product_video"] as const).map((x) => <option key={x} value={x} disabled={x === "product_video" && !data.products.length}><Tr>{String(AD_FORMAT_LABEL[x] ?? "")}</Tr></option>)}
                  </Select>
                )}</Field>
                <Field tone="light" label={tr("Button")} error={err("cta")}>{(p) => <Select {...p} tone="light" value={f.cta} onChange={(e) => setF({ ...f, cta: e.target.value, productId: "" })}>{goal.ctas.map((c) => <option key={c.key} value={c.key}><Tr>{String(c.label ?? "")}</Tr></option>)}</Select>}</Field>
              </div>
              {needsProduct && (
                <Field tone="light" label={tr(goal.destination === "product" ? "Where the button leads" : "Product on the card")} error={err("productId")} hint={tr(f.objective === "conversions" ? "Only products with a checkout link (or services) can report purchases." : undefined)}>
                  {(p) => <Select {...p} tone="light" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}><option value="">{tr("Choose…")}</option>{productChoices.map((x) => <option key={x.id} value={x.id}><Tr>{String(x.title ?? "")}</Tr>{x.kind === "service" ? " (service)" : ""}</option>)}</Select>}
                </Field>
              )}
              {goal.destination === "competition" && (
                <Field tone="light" label={tr("Competition")} error={err("competitionId")}>{(p) => <Select {...p} tone="light" value={f.competitionId} onChange={(e) => setF({ ...f, competitionId: e.target.value })}><option value="">{tr("Choose…")}</option>{data.competitions.map((c) => <option key={c.id} value={c.id}><Tr>{String(c.title ?? "")}</Tr></option>)}</Select>}</Field>
              )}
              {goal.destination === "profile" && <p className="text-sm text-ink-600"><Tr>{"The button opens your business page on VYBE."}</Tr></p>}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Countries"}</Tr>{" "}{err("countries") && <span className="text-danger-600">— {err("countries")}</span>}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {COUNTRIES.map((c) => {
                    const on = f.countries.includes(c.code);
                    return <button type="button" key={c.code} aria-pressed={on} onClick={() => setF({ ...f, countries: on ? f.countries.filter((x) => x !== c.code) : [...f.countries, c.code] })}
                      className={clsx("rounded-full px-3 py-1 text-sm ring-1", on ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}>{c.name}</button>;
                  })}
                </div>
              </fieldset>
              <Field tone="light" label={tr("Minimum age")} hint={tr("Ads are never shown to anyone under 18.")} error={err("minAge")}>{(p) => <Select {...p} tone="light" value={String(f.minAge)} onChange={(e) => setF({ ...f, minAge: Number(e.target.value) })}>{[18, 21, 25, 30].map((a) => <option key={a} value={a}>{a}+</option>)}</Select>}</Field>
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-ink-800"><Tr>{"Interests"}</Tr>{" "}<span className="font-normal text-ink-500"><Tr>{"(optional, up to 5)"}</Tr></span> {err("interests") && <span className="text-danger-600">— {err("interests")}</span>}</legend>
                <p className="mb-2 text-sm text-ink-600"><Tr>{"Only interests people picked for themselves in their profile. VYBE doesn't guess interests for ads, and sensitive categories can't be targeted. Leave empty to reach everyone above."}</Tr></p>
                <div className="flex flex-wrap gap-1.5">
                  {data.interests.map((i) => {
                    const on = f.interests.includes(i.slug);
                    return <button type="button" key={i.slug} aria-pressed={on} disabled={!on && f.interests.length >= 5} onClick={() => setF({ ...f, interests: on ? f.interests.filter((x) => x !== i.slug) : [...f.interests, i.slug] })}
                      className={clsx("rounded-full px-3 py-1 text-sm ring-1 disabled:opacity-50", on ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}>{i.name}</button>;
                  })}
                </div>
              </fieldset>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-[1fr_110px] gap-3">
                <Field tone="light" label={tr("Total budget")} error={err("budget")}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} />}</Field>
                <Field tone="light" label={tr("Currency")} error={err("currency")}>{(p) => <Select {...p} tone="light" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{Object.keys(data.cpm).map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
              </div>
              <p className="text-sm text-ink-600"><Tr>{"Price in this version: a fixed"}</Tr>{" "}{formatMoney(cpm, f.currency)}{" "}<Tr>{"per 1,000 impressions. The budget is spread evenly over the days the campaign can run."}</Tr></p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field tone="light" label={tr("Starts")} error={err("startAt")}>{(p) => <Input {...p} tone="light" type="datetime-local" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />}</Field>
                <Field tone="light" label={tr("Ends")} error={err("endAt")}>{(p) => <Input {...p} tone="light" type="datetime-local" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />}</Field>
              </div>
              <Checkbox tone="light" label={tr("Only run on certain days and hours")} checked={f.scheduled} onChange={(e) => setF({ ...f, scheduled: e.target.checked })} />
              {f.scheduled && (
                <div className="space-y-3 rounded-2xl bg-ink-50 p-4">
                  <fieldset>
                    <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Days"}</Tr>{" "}{(err("schedule") || err("schedule.days")) && <span className="text-danger-600">— {err("schedule") ?? err("schedule.days")}</span>}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((d, i) => {
                        const on = f.days.includes(i);
                        return <button type="button" key={d} aria-pressed={on} onClick={() => setF({ ...f, days: on ? f.days.filter((x) => x !== i) : [...f.days, i].sort() })}
                          className={clsx("w-12 rounded-full py-1 text-sm ring-1", on ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200")}>{d}</button>;
                      })}
                    </div>
                  </fieldset>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field tone="light" label={tr("From")}>{(p) => <Select {...p} tone="light" value={String(f.startHour)} onChange={(e) => setF({ ...f, startHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</Select>}</Field>
                    <Field tone="light" label={tr("Until")} error={err("schedule.endHour")}>{(p) => <Select {...p} tone="light" value={String(f.endHour)} onChange={(e) => setF({ ...f, endHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => h + 1).map((h) => <option key={h} value={h}>{h === 24 ? "24:00" : hourLabel(h)}</option>)}</Select>}</Field>
                    <Field tone="light" label={tr("Time zone")}>{(p) => <Select {...p} tone="light" value={f.timeZone} onChange={(e) => setF({ ...f, timeZone: e.target.value })}>{zones().map((z) => <option key={z}>{z}</option>)}</Select>}</Field>
                  </div>
                </div>
              )}
              {f.objective === "conversions" && (
                <Field tone="light" label={tr("Count purchases made within")} hint={tr("After someone taps the ad. Purchases reported later than this don't count.")} error={err("attributionDays")}>
                  {(p) => <Select {...p} tone="light" value={String(f.attributionDays)} onChange={(e) => setF({ ...f, attributionDays: Number(e.target.value) })}>{[1, 7, 28].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}</Select>}
                </Field>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                {[
                  ["Name", f.name], ["Goal", goal.label], ["Format", AD_FORMAT_LABEL[f.format]], ["Button", ctaLabel],
                  ["Leads to", goal.destination === "product" ? product?.title ?? "—" : goal.destination === "competition" ? competition?.title ?? "—" : `${businessName} on VYBE`],
                  ["Countries", countryLabel.list(f.countries)], ["Ages", `${f.minAge}+`],
                  ["Interests", f.interests.length ? f.interests.map((s) => data.interests.find((i) => i.slug === s)?.name ?? s).join(", ") : "Anyone"],
                  ["Budget", formatMoney(budgetMinor, f.currency)], ["Dates", `${new Date(f.start).toLocaleString()} → ${new Date(f.end).toLocaleString()}`],
                  ["Schedule", f.scheduled ? `${f.days.map((d) => WEEKDAYS[d]).join(", ")}, ${hourLabel(f.startHour)}–${f.endHour === 24 ? "24:00" : hourLabel(f.endHour)} (${f.timeZone})` : "Any time"],
                  ...(f.objective === "conversions" ? [["Purchases counted within", `${f.attributionDays} day${f.attributionDays > 1 ? "s" : ""} of a tap`]] : []),
                ].map(([k, v]) => <div key={k}><dt className="text-ink-500"><Tr>{k}</Tr></dt><dd className="font-medium text-ink-900">{v}</dd></div>)}
              </dl>

              <section aria-labelledby="est-h" className="rounded-2xl bg-ink-50 p-4">
                <div className="flex items-center gap-2">
                  <h3 id="est-h" className="font-semibold text-ink-950"><Tr>{"Estimates"}</Tr></h3>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-ink-700 ring-1 ring-ink-200"><Tr>{"Estimate, not a guarantee"}</Tr></span>
                  <Button size="sm" variant="outline-light" className="ms-auto" loading={estimating} onClick={() => void runEstimate()}><Tr>{"Recalculate"}</Tr></Button>
                </div>
                {estimate ? (
                  <div className="mt-3 space-y-2 text-sm">
                    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div><dt className="text-ink-500"><Tr>{"Impressions your budget buys"}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums"><Tr>{"up to"}</Tr>{" "}{estimate.impressionsMax.toLocaleString("en")}</dd></div>
                      <div><dt className="text-ink-500"><Tr>{"People who match today"}</Tr></dt><dd className="font-semibold text-ink-900">{estimate.audience}</dd></div>
                      <div><dt className="text-ink-500"><Tr>{"Days it can run"}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums">{estimate.activeDays}</dd></div>
                      <div><dt className="text-ink-500"><Tr>{"Taps"}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums"><Tr>{estimate.clicks ? `${estimate.clicks.low.toLocaleString("en")}–${estimate.clicks.high.toLocaleString("en")}` : "No estimate"}</Tr></dd><dd className="text-xs text-ink-500">{estimate.clicksBasis}</dd></div>
                      {f.objective === "conversions" && <div><dt className="text-ink-500"><Tr>{"Reported purchases"}</Tr></dt><dd className="font-semibold text-ink-900 tabular-nums"><Tr>{estimate.conversions ? `${estimate.conversions.low}–${estimate.conversions.high}` : "No estimate"}</Tr></dd><dd className="text-xs text-ink-500">{estimate.conversionsBasis}</dd></div>}
                    </dl>
                    {(estimate.audienceTooSmall || estimate.mayUnderdeliver) && (
                      <p className="flex gap-2 rounded-xl bg-warning-500/15 p-2.5 text-ink-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <Tr>{estimate.audienceTooSmall ? "Very few people match these settings, so the campaign may spend little or nothing. Try more countries or fewer interests." : "Your audience may be too small to use the whole budget (each person sees an ad at most 3 times a day)."}</Tr></p>
                    )}
                    <p className="text-xs text-ink-500">{estimate.note}</p>
                  </div>
                ) : <p className="mt-2 text-sm text-ink-600"><Tr>{estimating ? "Checking your settings…" : "Fix the issues above, then recalculate."}</Tr></p>}
              </section>

              <Checkbox tone="light" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}
                label={<><Tr>{"I confirm a total budget of"}</Tr>{" "}<strong>{formatMoney(budgetMinor, f.currency)}</strong><Tr>{". It's recorded on our Billing statements (nothing is charged until a payment provider is connected), the ad is labelled “Sponsored”, and it appears in the public ad library."}</Tr></>} />
              <Button className="w-full sm:w-auto" icon={<Rocket className="size-4" aria-hidden />} loading={launching} disabled={!confirmed || !estimate} onClick={launch}><Tr>{"Submit for review"}</Tr></Button>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-ink-100 pt-4">
            <Button variant="outline-light" icon={<ArrowLeft className="size-4" aria-hidden />} disabled={step === 0} onClick={() => setStep(step - 1)}><Tr>{"Back"}</Tr></Button>
            {step < 4 && <Button icon={<ArrowRight className="size-4" aria-hidden />} disabled={!stepValid[step]} onClick={() => setStep(step + 1)}><Tr>{"Next"}</Tr></Button>}
          </div>
        </Panel>

        <aside aria-label={tr("Ad preview")} className="xl:sticky xl:top-6 xl:self-start">
          <p className="mb-2 text-sm font-semibold text-ink-700"><Tr>{"Preview"}</Tr></p>
          <div className="relative mx-auto aspect-[9/16] w-full max-w-[280px] overflow-hidden rounded-3xl bg-ink-900 text-white shadow-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {video?.posterUrl && <img src={video.posterUrl} alt="" className="absolute inset-0 size-full object-cover" />}
            <div className="absolute inset-x-0 bottom-0 space-y-2 bg-gradient-to-t from-black/85 to-transparent p-3 pt-16">
              <p className="text-sm font-semibold">{businessName}</p>
              {video?.caption && <p className="line-clamp-2 text-xs text-white/85">{video.caption}</p>}
              <span className="inline-block rounded-md bg-gold-400 px-2 py-0.5 text-[11px] font-bold tracking-wide text-ink-950 uppercase"><Tr>{"Sponsored"}</Tr></span>
              {f.format === "product_video" && product && (
                <span className="flex items-center gap-2 rounded-xl bg-white/95 p-1.5 pe-3 text-ink-950">
                  <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-ink-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {product.imageUrl ? <img src={product.imageUrl} alt="" className="size-full object-cover" /> : <ShoppingBag className="size-4 text-ink-500" aria-hidden />}
                  </span>
                  <span className="min-w-0 text-xs"><span className="block truncate font-semibold">{product.title}</span>{product.price && <span className="text-ink-600">{formatMoney(product.price.min, product.currency)}</span>}</span>
                </span>
              )}
              <span className="block rounded-xl bg-volt-400 py-2 text-center text-sm font-bold text-ink-950">{ctaLabel}</span>
            </div>
          </div>
          <p className="mx-auto mt-2 max-w-[280px] text-xs text-ink-500"><Tr>{"How it appears in the For You feed. Sponsored videos are limited to one per page and three a day per person."}</Tr></p>
        </aside>
      </div>
    </div>
  );
}
