"use client";

import { BROADCAST_TYPE_LABEL, BROADCAST_TYPES, COUNTRIES, SERVICE_TYPES, type BroadcastType } from "@vybe/domain";
import clsx from "clsx";
import { CalendarClock, Info, Megaphone, MousePointerClick, Send, ShieldCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { CountryName } from "@/components/i18n/country";

interface Suppressed { reason: string; label: string; count: number }
interface Limits { perBusinessPerDay: number; perBusinessPerWeek: number; usedToday: number; usedThisWeek: number; perRecipientPerBusinessPerWeek: number; unverifiedRecipientCap: number }
interface Row {
  id: string; type: BroadcastType; title: string; body: string; link: string | null; status: string; consentBasis: string; scheduledAt: string; sentAt: string | null;
  eligibleCount: number; deliveredCount: number; emailCount: number; opens: number; clicks: number; unsubscribes: number; reports: number; suppressed: Suppressed[];
}
export interface BroadcastList { data: Row[]; limits: Limits; competitions: { id: string; title: string; status: string }[]; verified: boolean }
interface Estimate { consentBasis: string; segment: number; eligible: number; suppressed: Suppressed[]; limits: Limits; canSend: boolean; blockedReason: string | null; quietHours: string }

const pct = (n: number, d: number) => (d >= 5 ? `${Math.round((n / d) * 100)}%` : "—");

export function Broadcasts({ businessId, businessSlug, data, canSend }: { businessId: string; businessSlug: string; data: BroadcastList; canSend: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [type, setType] = useState<BroadcastType>("new_product");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState(`/b/${businessSlug}`);
  const [audienceKind, setAudienceKind] = useState<"subscribers" | "competition_participants">("subscribers");
  const [countries, setCountries] = useState<string[]>([]);
  const [competitionId, setCompetitionId] = useState(data.competitions[0]?.id ?? "");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const payload = useMemo(() => ({
    type, title: title || "Untitled update", body: body || "Draft body for the estimate.", link: link || undefined,
    audience: audienceKind === "subscribers" ? { kind: "subscribers" as const, countries, languages: [] } : { kind: "competition_participants" as const, competitionId },
    scheduledAt: when === "later" && at ? new Date(at).toISOString() : undefined,
  }), [type, title, body, link, audienceKind, countries, competitionId, when, at]);

  const serviceOnly = audienceKind === "competition_participants";
  useEffect(() => { if (serviceOnly && !SERVICE_TYPES.includes(type)) setType("reward_update"); }, [serviceOnly, type]);

  // Live estimate (debounced). Counts only — never individual people.
  useEffect(() => {
    if (audienceKind === "competition_participants" && !competitionId) { setEstimate(null); return; }
    const t = setTimeout(async () => {
      setEstimating(true);
      try { setEstimate(await api<Estimate>(`/businesses/${businessId}/broadcasts/estimate`, { method: "POST", body: { ...payload, title: "Estimate", body: "Estimate only — not sent." } })); setEstimateError(null); }
      catch (e) { setEstimate(null); setEstimateError(e instanceof ApiError ? (Object.values(e.fieldErrors())[0] ?? e.message) : "Couldn't calculate the audience"); }
      finally { setEstimating(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [businessId, payload, audienceKind, competitionId]);

  async function send() {
    setSending(true);
    setErrors({});
    try {
      await api(`/businesses/${businessId}/broadcasts`, { method: "POST", body: { ...payload, title, body } });
      toast("success", when === "now" ? "Sending now — stats appear below" : "Scheduled");
      setTitle(""); setBody("");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) { const fe = e.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast("error", e.message); }
      else toast("error", tr("Couldn't send"));
    } finally { setSending(false); }
  }

  const l = estimate?.limits ?? data.limits;
  return (
    <div className="space-y-6">
      {!data.verified && <Alert kind="info" title={tr("Unverified business")}><Tr>{"Each broadcast can reach up to"}</Tr>{" "}{data.limits.unverifiedRecipientCap.toLocaleString("en")}{" "}<Tr>{"people until your business is verified."}</Tr></Alert>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
        <Panel title={tr("New broadcast")}>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field tone="light" label={tr("Audience")}>
                {(p) => (
                  <Select {...p} tone="light" value={audienceKind} onChange={(e) => setAudienceKind(e.target.value as typeof audienceKind)}>
                    <option value="subscribers">{tr("People who opted in to your updates")}</option>
                    <option value="competition_participants" disabled={!data.competitions.length}>{tr("Participants of a competition (service notices)")}</option>
                  </Select>
                )}
              </Field>
              <Field tone="light" label={tr("Type")} error={errors.type}>
                {(p) => (
                  <Select {...p} tone="light" value={type} onChange={(e) => setType(e.target.value as BroadcastType)}>
                    {BROADCAST_TYPES.filter((t) => !serviceOnly || SERVICE_TYPES.includes(t)).map((t) => <option key={t} value={t}><Tr>{String(BROADCAST_TYPE_LABEL[t] ?? "")}</Tr></option>)}
                  </Select>
                )}
              </Field>
            </div>
            {audienceKind === "subscribers" ? (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{"Countries"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"(optional — leave empty for all)"}</Tr></span></legend>
                <div className="flex flex-wrap gap-1.5">
                  {COUNTRIES.map((c) => {
                    const on = countries.includes(c.code);
                    return <button type="button" key={c.code} aria-pressed={on} onClick={() => setCountries((s) => (on ? s.filter((x) => x !== c.code) : [...s, c.code]))}
                      className={clsx("rounded-full px-3 py-1 text-sm ring-1", on ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}><CountryName code={c.code} /></button>;
                  })}
                </div>
                <p className="mt-1.5 text-xs text-ink-500"><Tr>{"Region targeting needs people to set a region on their profile, which isn't collected yet."}</Tr></p>
              </fieldset>
            ) : (
              <Field tone="light" label={tr("Competition")}>
                {(p) => <Select {...p} tone="light" value={competitionId} onChange={(e) => setCompetitionId(e.target.value)}>{data.competitions.map((c) => <option key={c.id} value={c.id}><Tr>{String(c.title ?? "")}</Tr></option>)}</Select>}
              </Field>
            )}
            <Field tone="light" label={tr("Headline")} error={errors.title}>{(p) => <Input {...p} tone="light" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={tr("Our new za'atar blend is here")} />}</Field>
            <Field tone="light" label={tr("Message")} error={errors.body} hint={`${body.length}/500`}>{(p) => <Textarea {...p} tone="light" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} />}</Field>
            <Field tone="light" label={tr("Link")} optional error={errors.link} hint={tr("A VYBE page, like your profile, a product or a competition.")}>{(p) => <Input {...p} tone="light" value={link} onChange={(e) => setLink(e.target.value)} placeholder="/b/your-business" />}</Field>
            <fieldset className="flex flex-wrap items-center gap-4 text-sm">
              <legend className="sr-only"><Tr>{"When"}</Tr></legend>
              <label className="flex items-center gap-2"><input type="radio" checked={when === "now"} onChange={() => setWhen("now")} className="accent-ink-950" /><Tr>{"Send now"}</Tr></label>
              <label className="flex items-center gap-2"><input type="radio" checked={when === "later"} onChange={() => setWhen("later")} className="accent-ink-950" /><Tr>{"Schedule"}</Tr></label>
              {when === "later" && <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label={tr("Send at")} className="h-9 rounded-xl bg-white px-3 ring-1 ring-ink-200" />}
            </fieldset>
            {errors.scheduledAt && <p className="text-sm text-danger-500">{errors.scheduledAt}</p>}
          </div>
        </Panel>

        <Panel title={tr("Before you send")}>
          {!estimate ? <div className="grid h-32 place-items-center">{estimating ? <Spinner /> : <p className={clsx("text-sm", estimateError ? "text-danger-500" : "text-ink-500")}><Tr>{estimateError ?? "Choose an audience."}</Tr></p>}</div> : (
            <div className={clsx("space-y-4 text-sm", estimating && "opacity-60")}>
              <div>
                <p className="flex items-center gap-1.5 text-ink-500"><Users className="size-4" aria-hidden /><Tr>{"Will receive it"}</Tr></p>
                <p className="font-display text-4xl font-bold text-ink-950 tabular-nums">{estimate.eligible.toLocaleString("en")}</p>
                <p className="text-xs text-ink-500"><Tr>{"of"}</Tr>{" "}{estimate.segment.toLocaleString("en")}{" "}<Tr>{"in this segment · consent basis:"}</Tr>{" "}<Tr>{estimate.consentBasis === "marketing_opt_in" ? "opted in to updates" : "competition participation (service notices only)"}</Tr></p>
              </div>
              {estimate.suppressed.length > 0 && (
                <div>
                  <p className="font-semibold text-ink-800"><Tr>{"Excluded"}</Tr></p>
                  <ul className="mt-1 space-y-1">{estimate.suppressed.map((s) => <li key={s.reason} className="flex justify-between gap-2 text-ink-600"><span><Tr>{String(s.label ?? "")}</Tr></span><span className="tabular-nums">{s.count}</span></li>)}</ul>
                </div>
              )}
              <div className="rounded-2xl bg-ink-50 p-3 text-xs text-ink-600">
                <p className="flex items-center gap-1.5 font-semibold text-ink-800"><ShieldCheck className="size-4" aria-hidden /><Tr>{"Limits"}</Tr></p>
                <ul className="mt-1 space-y-0.5">
                  <li><Tr>{"Your sends:"}</Tr>{" "}{l.usedToday}/{l.perBusinessPerDay}{" "}<Tr>{"in 24h ·"}</Tr>{" "}{l.usedThisWeek}/{l.perBusinessPerWeek}{" "}<Tr>{"in 7 days"}</Tr></li>
                  <li><Tr>{"Each person gets at most"}</Tr>{" "}{l.perRecipientPerBusinessPerWeek}{" "}<Tr>{"of your updates a week, and can set a lower limit across all businesses."}</Tr></li>
                  <li><Tr>{"Never sent to anyone under 18, or where broadcasts aren't allowed."}</Tr></li>
                </ul>
                <p className="mt-2 flex gap-1.5"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />{estimate.quietHours}</p>
              </div>
              {estimate.blockedReason && <p className="text-sm font-medium text-warning-500">{estimate.blockedReason}</p>}
              <Button className="w-full" icon={when === "now" ? <Send className="size-4" aria-hidden /> : <CalendarClock className="size-4" aria-hidden />} loading={sending}
                disabled={!canSend || !estimate.canSend || title.trim().length < 3 || body.trim().length < 10 || (when === "later" && !at)} onClick={send}>
                <Tr>{when === "now" ? `Send to ${estimate.eligible.toLocaleString("en")}` : "Schedule"}</Tr>
              </Button>
            </div>
          )}
        </Panel>
      </div>

      <Panel title={tr("History")}>
        {data.data.length === 0 ? <EmptyState icon={<Megaphone className="size-6" aria-hidden />} title={tr("No broadcasts yet")}><Tr>{"Your sent and scheduled updates appear here with delivery stats."}</Tr></EmptyState> : (
          <ul className="divide-y divide-ink-100">
            {data.data.map((b) => (
              <li key={b.id} className="py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={b.status === "sent" ? "success" : b.status === "cancelled" ? "neutral" : "info"}>{b.status}</Badge>
                  <Badge>{BROADCAST_TYPE_LABEL[b.type] ?? b.type}</Badge>
                  <p className="min-w-0 flex-1 truncate font-semibold text-ink-900"><Tr>{String(b.title ?? "")}</Tr></p>
                  <span className="text-xs text-ink-500">{b.sentAt ? <><Tr>{"Sent"}</Tr>{" "}<LocalTime iso={b.sentAt} /></> : <><Tr>{"For"}</Tr>{" "}<LocalTime iso={b.scheduledAt} /></>}</span>
                  {b.status === "scheduled" && <Button size="sm" variant="ghost" className="text-danger-500" onClick={async () => {
                    try { await api(`/broadcasts/${b.id}/cancel`, { method: "POST" }); toast("success", tr("Cancelled")); router.refresh(); }
                    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't cancel"); }
                  }}><Tr>{"Cancel"}</Tr></Button>}
                </div>
                {b.status === "sent" && (
                  <dl className="mt-3 grid grid-cols-3 gap-3 text-sm sm:grid-cols-6">
                    {[["Delivered", b.deliveredCount], ["Emailed", b.emailCount], ["Opened", `${b.opens} · ${pct(b.opens, b.deliveredCount)}`], ["Clicked", `${b.clicks} · ${pct(b.clicks, b.deliveredCount)}`], ["Unsubscribed", b.unsubscribes], ["Reported", b.reports]].map(([k, v]) => (
                      <div key={k as string}><dt className="text-xs text-ink-500">{k as string}</dt><dd className="font-semibold text-ink-900 tabular-nums">{String(v)}</dd></div>
                    ))}
                  </dl>
                )}
                {b.suppressed.length > 0 && <p className="mt-2 text-xs text-ink-500"><MousePointerClick className="me-1 inline size-3" aria-hidden /><Tr>{"Excluded:"}</Tr>{" "}{b.suppressed.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(" · ")}</p>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-ink-400"><Tr>{"Stats are aggregated. Rates show once at least 5 people received an update. You never see who opened or unsubscribed."}</Tr></p>
      </Panel>
    </div>
  );
}
