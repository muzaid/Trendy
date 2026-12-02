"use client";

import {
  COUNTRIES, formatMoney, FORMAT_LABELS, FULFILLMENT_LABELS, FULFILLMENT_METHODS, officialRules, ordinal, PRIZE_TYPE_LABELS, PRIZE_TYPES,
  SUPPORTED_CURRENCIES, type CompetitionDraft, type PrizeInput, JUDGING_LABELS, JUDGING_METHODS, RUBRIC_METHODS, VOTE_METHODS, tieRuleText, type JudgingConfig,
} from "@vybe/domain";
import clsx from "clsx";
import { AlertCircle, Check, CheckCircle2, FileCheck2, ImagePlus, Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ProductPicker } from "@/components/product/product-picker";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select, Textarea, controlClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { LaunchCheckResult, ManageData } from "@/lib/competition-types";
import { LocalTime } from "@/components/ui/local-time";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const STEPS = ["Basics", "Who can enter", "How to enter", "Judging", "Prizes", "Everyone-wins reward", "Review & launch"] as const;

function stepForField(field: string) {
  if (field.startsWith("eligibility")) return 1;
  if (field.startsWith("entryRules") || field.startsWith("linkedProductIds")) return 2;
  if (["rubric", "judgingMethod", "engagementMetric", "judgingConfig"].some((f) => field.startsWith(f))) return 3;
  if (field.startsWith("prizes")) return 4;
  if (field.startsWith("participantReward")) return 5;
  return 0;
}

const toLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

const blankPrize = (rank: number): PrizeInput => ({
  kind: "rank", rank, awardName: null, title: "", description: "", prizeType: "voucher", value: "", quantity: 1, fulfillmentMethod: "email_voucher",
  deliveryDays: 14, claimWindowDays: 14, shipsTo: null, taxResponsibility: "business", restrictions: "",
});

const TIER_TONE = { low: "neutral", medium: "warning", high: "danger" } as const;

export function Builder({ businessId, businessName, data }: { businessId: string; businessName: string; data: ManageData }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<CompetitionDraft>(data.draft);
  const [step, setStep] = useState(0);
  const [launch, setLaunch] = useState<LaunchCheckResult>(data.launch);
  const [assurance, setAssurance] = useState(data.prizes);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState({ holdsPrizes: false, legalAuthority: false, rulesAccurate: false });
  const [submitting, setSubmitting] = useState(false);
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const evidenceTarget = useRef<{ prizeId?: string; reward?: boolean } | null>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const [coverUrl, setCoverUrl] = useState(data.competition.coverUrl);

  const update = (patch: Partial<CompetitionDraft>) => { setD((s) => ({ ...s, ...patch })); setDirty(true); };
  const setCfg = (patch: Partial<JudgingConfig>) => update({ judgingConfig: { ...d.judgingConfig, ...patch } });
  const upElig = (patch: Partial<CompetitionDraft["eligibility"]>) => update({ eligibility: { ...d.eligibility, ...patch } });
  const upEntry = (patch: Partial<CompetitionDraft["entryRules"]>) => update({ entryRules: { ...d.entryRules, ...patch } });
  const upPrize = (i: number, patch: Partial<PrizeInput>) => update({ prizes: d.prizes.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const issuesFor = (prefix: string) => launch.issues.filter((i) => i.field === prefix || i.field.startsWith(`${prefix}.`));
  const err = (field: string) => launch.issues.find((i) => i.field === field)?.message;

  async function save(nextStep?: number) {
    setSaving(true);
    try {
      const res = await api<{ draft: CompetitionDraft; launch: LaunchCheckResult; prizes: ManageData["prizes"] }>(`/competitions/${data.competition.id}`, { method: "PATCH", body: d });
      setD(res.draft);
      setLaunch(res.launch);
      setAssurance(res.prizes.map((p) => ({ ...p, assuranceNote: assurance.find((a) => a.id === p.id)?.assuranceNote ?? null })));
      setDirty(false);
      if (nextStep !== undefined) setStep(nextStep);
      return true;
    } catch (e) {
      toast("error", e instanceof ApiError ? (e.details?.[0] ? `${e.details[0].path}: ${e.details[0].message}` : e.message) : "Couldn't save");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(file: File) {
    const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", { method: "POST", body: { kind: "image", mimeType: file.type, byteSize: file.size, businessId } });
    const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error?.message ?? "Upload failed");
    return body.asset as { id: string; fileUrl: string };
  }

  async function onEvidence(file: File) {
    const t = evidenceTarget.current;
    if (!t) return;
    setUploadingFor(t.prizeId ?? "reward");
    try {
      const asset = await uploadImage(file);
      await api(`/competitions/${data.competition.id}/evidence`, { method: "POST", body: { prizeId: t.prizeId ?? null, forReward: !!t.reward, mediaAssetId: asset.id, evidenceType: t.reward ? "funding_confirmation" : "invoice", note: file.name } });
      toast("success", tr("Evidence uploaded — VYBE will review it when you submit."));
      router.refresh();
      const check = await api<LaunchCheckResult>(`/competitions/${data.competition.id}/launch-check`);
      setLaunch(check);
      if (t.prizeId) setAssurance((a) => a.map((x) => (x.id === t.prizeId ? { ...x, assuranceStatus: "evidence_submitted" } : x)));
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploadingFor(null);
    }
  }

  async function onCover(file: File) {
    try {
      const asset = await uploadImage(file);
      update({ coverAssetId: asset.id });
      setCoverUrl(asset.fileUrl);
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Upload failed");
    }
  }

  async function submit() {
    if (dirty && !(await save())) return;
    setSubmitting(true);
    try {
      const res = await api<{ status: string }>(`/competitions/${data.competition.id}/submit`, { method: "POST", body: { confirmations: confirm } });
      toast("success", res.status === "review_pending" ? "Submitted for VYBE review — we check prize evidence before it goes live." : res.status === "active" ? "Your competition is live!" : "Scheduled — it opens automatically at the start time.");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't submit");
      if (e instanceof ApiError && e.details?.length) setLaunch((l) => ({ ...l, issues: e.details!.map((x) => ({ code: "server", field: x.path, message: x.message })) }));
    } finally {
      setSubmitting(false);
    }
  }

  const evidenceFor = (prizeId?: string, reward?: boolean) => data.evidence.filter((e) => (reward ? e.rewardId : e.prizeId === prizeId));

  const assuranceRow = (status: string, tier: string, onUpload: () => void, busy: boolean, files: ManageData["evidence"], note?: string | null) => (
    <div className="mt-3 rounded-xl bg-white p-3 ring-1 ring-ink-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm">
          <ShieldCheck className="size-4 text-ink-500" aria-hidden />
          <span className="font-semibold text-ink-800"><Tr>{"Assurance"}</Tr></span>
          <Badge tone={TIER_TONE[tier as keyof typeof TIER_TONE] ?? "neutral"}>{tier}<Tr>{"-value"}</Tr></Badge>
          {tier === "low" ? <span className="text-ink-500"><Tr>{"Your confirmation at launch is enough."}</Tr></span> : (
            <Badge tone={status === "verified" ? "success" : status === "evidence_submitted" ? "info" : status === "rejected" ? "danger" : "warning"}>
              <Tr>{status === "verified" ? "Verified" : status === "evidence_submitted" ? "Evidence submitted" : status === "rejected" ? "Rejected — upload again" : "Evidence needed"}</Tr>
            </Badge>
          )}
        </p>
        {tier !== "low" && status !== "verified" && (
          <Button size="sm" variant="outline-light" loading={busy} onClick={onUpload} icon={<Upload className="size-3.5" aria-hidden />}><Tr>{"Upload proof"}</Tr></Button>
        )}
      </div>
      {tier !== "low" && <p className="mt-1.5 text-xs text-ink-500"><Tr>{"Upload an invoice, inventory photo or funding confirmation (image). VYBE reviews it before launch. Deposit/escrow through the payment provider arrives with payouts."}</Tr></p>}
      {note && <p className="mt-1.5 text-xs font-medium text-danger-500"><Tr>{"Reviewer:"}</Tr>{" "}{note}</p>}
      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.id}><a href={f.url ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2 py-1 text-xs text-ink-700 ring-1 ring-ink-200 hover:bg-ink-100"><FileCheck2 className="size-3.5" aria-hidden />{f.evidenceType.replace("_", " ")} · <LocalTime iso={f.createdAt} style="date" /></a></li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[200px_minmax(0,1fr)_300px]">
      {/* steps */}
      <nav aria-label={tr("Builder steps")} className="xl:sticky xl:top-8 xl:self-start">
        <ol className="flex gap-1 overflow-x-auto xl:flex-col">
          {STEPS.map((s, i) => {
            const n = launch.issues.filter((x) => stepForField(x.field) === i).length;
            return (
              <li key={s} className="shrink-0">
                <button onClick={() => setStep(i)} aria-current={step === i ? "step" : undefined}
                  className={clsx("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm font-medium", step === i ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-white")}>
                  <span className={clsx("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold", step === i ? "bg-volt-400 text-ink-950" : i === 6 ? (launch.ready ? "bg-success-50 text-success-500" : "bg-ink-100 text-ink-500") : n ? "bg-warning-50 text-warning-500" : "bg-success-50 text-success-500")}>
                    {i === 6 ? (launch.ready ? <Check className="size-3.5" aria-hidden /> : 7) : n ? n : <Check className="size-3.5" aria-hidden />}
                  </span>
                  {s}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* step content */}
      <div className="min-w-0 space-y-6">
        {data.competition.reviewNote && <Alert kind="warning" title={tr("Changes requested by VYBE")}>{data.competition.reviewNote}</Alert>}

        {step === 0 && (
          <Panel title={tr("Basics")}>
            <div className="space-y-5">
              <Field tone="light" label={tr("Title")} error={err("title")}>{(p) => <Input tone="light" {...p} value={d.title} maxLength={100} onChange={(e) => update({ title: e.target.value })} />}</Field>
              <Field tone="light" label={tr("Tagline")} optional hint={`${d.tagline.length}/140 · shown on cards`}>{(p) => <Input tone="light" {...p} value={d.tagline} maxLength={140} onChange={(e) => update({ tagline: e.target.value })} />}</Field>
              <Field tone="light" label={tr("Description")} error={err("description")} hint={tr("What should entrants do, and why should they care?")}>{(p) => <Textarea tone="light" {...p} value={d.description} maxLength={5000} onChange={(e) => update({ description: e.target.value })} className="min-h-32" />}</Field>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field tone="light" label={tr("Format")}>{(p) => <Select tone="light" {...p} value={d.format} onChange={(e) => update({ format: e.target.value as CompetitionDraft["format"] })}>{Object.entries(FORMAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
                <Field tone="light" label={tr("Currency for prize values")}>{(p) => <Select tone="light" {...p} value={d.currency} onChange={(e) => update({ currency: e.target.value as CompetitionDraft["currency"] })}>{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <Field tone="light" label={tr("Entries open")} error={err("startAt")}>{(p) => <Input tone="light" {...p} type="datetime-local" className="px-3 text-sm" value={toLocal(d.startAt)} onChange={(e) => update({ startAt: fromLocal(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Entries close")} error={err("endAt")}>{(p) => <Input tone="light" {...p} type="datetime-local" className="px-3 text-sm" value={toLocal(d.endAt)} onChange={(e) => update({ endAt: fromLocal(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Results by")} error={err("resultsBy")}>{(p) => <Input tone="light" {...p} type="datetime-local" className="px-3 text-sm" value={toLocal(d.resultsBy)} onChange={(e) => update({ resultsBy: fromLocal(e.target.value) })} />}</Field>
              </div>
              <p className="text-xs text-ink-500"><Tr>{"Times are in your browser's time zone ("}</Tr>{Intl.DateTimeFormat().resolvedOptions().timeZone}<Tr>{"); entrants see them in theirs."}</Tr></p>
              <div>
                <p className="mb-2 text-sm font-medium text-ink-800"><Tr>{"Cover image"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"(optional)"}</Tr></span></p>
                <div className="flex items-center gap-4">
                  <div className="h-24 w-40 overflow-hidden rounded-xl bg-ink-100 ring-1 ring-ink-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {coverUrl && <img src={coverUrl} alt="" className="size-full object-cover" />}
                  </div>
                  <Button size="sm" variant="outline-light" icon={<ImagePlus className="size-4" aria-hidden />} onClick={() => coverRef.current?.click()}><Tr>{coverUrl ? "Replace" : "Upload"}</Tr></Button>
                  {coverUrl && <Button size="sm" variant="ghost" className="text-ink-500" onClick={() => { update({ coverAssetId: null }); setCoverUrl(null); }}><Tr>{"Remove"}</Tr></Button>}
                </div>
                <input ref={coverRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={tr("Upload cover image")} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onCover(f); e.target.value = ""; }} />
              </div>
            </div>
          </Panel>
        )}

        {step === 1 && (
          <Panel title={tr("Who can enter")}>
            <div className="space-y-5">
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink-800"><Tr>{"Countries"}</Tr></legend>
                <div className="flex flex-wrap gap-2">
                  {COUNTRIES.map((c) => {
                    const on = d.eligibility.countries.includes(c.code);
                    return (
                      <button key={c.code} type="button" aria-pressed={on} onClick={() => upElig({ countries: on ? d.eligibility.countries.filter((x) => x !== c.code) : [...d.eligibility.countries, c.code] })}
                        className={clsx("rounded-full px-3.5 py-1.5 text-sm ring-1", on ? "bg-ink-900 font-semibold text-white ring-ink-900" : "text-ink-700 ring-ink-200 hover:bg-ink-50")}>{c.name}</button>
                    );
                  })}
                </div>
                {issuesFor("eligibility.countries").map((i) => <p key={i.message} className="mt-2 text-[13px] text-danger-500">{i.message}</p>)}
              </fieldset>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <Field tone="light" label={tr("Minimum age")} error={err("eligibility.minAge")}>{(p) => <Input tone="light" {...p} type="number" min={13} max={99} value={d.eligibility.minAge} onChange={(e) => upElig({ minAge: Number(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Maximum age")} optional error={err("eligibility.maxAge")}>{(p) => <Input tone="light" {...p} type="number" min={13} max={120} value={d.eligibility.maxAge ?? ""} onChange={(e) => upElig({ maxAge: e.target.value ? Number(e.target.value) : null })} />}</Field>
                <Field tone="light" label={tr("Account at least (days old)")} hint={tr("Discourages throwaway accounts")}>{(p) => <Input tone="light" {...p} type="number" min={0} max={365} value={d.eligibility.minAccountAgeDays} onChange={(e) => upElig({ minAccountAgeDays: Number(e.target.value) })} />}</Field>
              </div>
              <Checkbox tone="light" checked={d.eligibility.mustFollowBusiness} onChange={(e) => upElig({ mustFollowBusiness: e.target.checked })} label={tr("Entrants must follow your business")} />
              <Checkbox tone="light" checked={d.eligibility.requiresPurchase} onChange={(e) => upElig({ requiresPurchase: e.target.checked })} label={tr("Require a purchase to enter (blocked unless every selected country's policy allows it)")} />
              {err("eligibility.requiresPurchase") && <p className="text-[13px] text-danger-500">{err("eligibility.requiresPurchase")}</p>}
              <p className="text-xs text-ink-500"><Tr>{"Your team members are always excluded. Age and country limits are checked when people enter and again before prizes are awarded."}</Tr></p>
            </div>
          </Panel>
        )}

        {step === 2 && (
          <Panel title={tr("How to enter")}>
            <div className="space-y-5">
              <Field tone="light" label={tr("Instructions for entrants")} error={err("entryRules.instructions")}>{(p) => <Textarea tone="light" {...p} value={d.entryRules.instructions} maxLength={2000} onChange={(e) => upEntry({ instructions: e.target.value })} />}</Field>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field tone="light" label={tr("Required hashtag")} optional error={err("entryRules.requiredHashtag")} hint={tr("Without the #")}>
                  {(p) => <Input tone="light" {...p} value={d.entryRules.requiredHashtag ?? ""} onChange={(e) => upEntry({ requiredHashtag: e.target.value.replace(/^#/, "").toLowerCase() || null })} placeholder="spicechallenge" />}
                </Field>
                <Field tone="light" label={tr("Entries per person")}>{(p) => <Input tone="light" {...p} type="number" min={1} max={10} value={d.entryRules.maxEntriesPerPerson} onChange={(e) => upEntry({ maxEntriesPerPerson: Number(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Shortest video (seconds)")} error={err("entryRules.minDurationSec")}>{(p) => <Input tone="light" {...p} type="number" min={1} max={180} value={d.entryRules.minDurationSec} onChange={(e) => upEntry({ minDurationSec: Number(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Longest video (seconds)")}>{(p) => <Input tone="light" {...p} type="number" min={1} max={180} value={d.entryRules.maxDurationSec} onChange={(e) => upEntry({ maxDurationSec: Number(e.target.value) })} />}</Field>
                <Field tone="light" label={tr("Participant limit")} optional error={err("entryRules.maxParticipants")} hint={tr("Leave empty for no limit. Entrants see how many places are left.")}>
                  {(p) => <Input tone="light" {...p} type="number" inputMode="numeric" min={1} max={1000000} value={d.entryRules.maxParticipants ?? ""} placeholder={tr("No limit")}
                    onChange={(e) => { const n = Math.floor(Number(e.target.value)); upEntry({ maxParticipants: e.target.value === "" || !Number.isFinite(n) || n < 1 ? null : n }); }} />}
                </Field>
              </div>
              <Checkbox tone="light" checked={d.entryRules.newVideosOnly} onChange={(e) => upEntry({ newVideosOnly: e.target.checked })} label={tr("Only videos posted during the competition count")} />
              <Checkbox tone="light" checked={d.entryRules.autoAccept} onChange={(e) => upEntry({ autoAccept: e.target.checked })} label={tr("Accept entries automatically (you can still reject them later with a reason)")} />
              <Checkbox tone="light" checked={d.entryRules.requireProductTag} onChange={(e) => upEntry({ requireProductTag: e.target.checked })} label={tr("Entrants must say which featured product their video shows")} />
              <div>
                <p className="mb-2 text-sm font-medium text-ink-800"><Tr>{"Featured products"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"(optional)"}</Tr></span></p>
                <ProductPicker businessId={businessId} tone="light" value={d.linkedProductIds} onChange={(ids) => update({ linkedProductIds: ids })} />
                {issuesFor("linkedProductIds").map((i) => <p key={i.message} className="mt-2 text-[13px] text-danger-500">{i.message}</p>)}
              </div>
            </div>
          </Panel>
        )}

        {step === 3 && (
          <Panel title={tr("Judging")}>
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {JUDGING_METHODS.map((k) => (
                  <button key={k} type="button" aria-pressed={d.judgingMethod === k} onClick={() => update({ judgingMethod: k, engagementMetric: k === "engagement" ? d.engagementMetric ?? "likes" : null })}
                    className={clsx("rounded-2xl p-4 text-start ring-1", d.judgingMethod === k ? "bg-ink-50 ring-ink-900" : "ring-ink-200 hover:ring-ink-400")}>
                    <p className="font-semibold text-ink-900">{JUDGING_LABELS[k].title}</p><p className="mt-1 text-xs text-ink-500">{JUDGING_LABELS[k].help}</p>
                  </button>
                ))}
              </div>
              {issuesFor("judgingMethod").map((i) => <Alert key={i.message} kind="warning">{i.message}</Alert>)}
              {d.judgingMethod === "engagement" && (
                <Field tone="light" label={tr("Winning metric")}>{(p) => <Select tone="light" {...p} value={d.engagementMetric ?? "likes"} onChange={(e) => update({ engagementMetric: e.target.value as "likes" | "views" })}><option value="likes">{tr("Most likes")}</option><option value="views">{tr("Most qualified views")}</option></Select>}</Field>
              )}
              {RUBRIC_METHODS.includes(d.judgingMethod) && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-medium text-ink-800"><Tr>{"Criteria"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"· weights total"}</Tr>{" "}{d.rubric.reduce((s, r) => s + r.weight, 0)}</span></p>
                    <Button size="sm" variant="outline-light" disabled={d.rubric.length >= 6} icon={<Plus className="size-3.5" aria-hidden />} onClick={() => update({ rubric: [...d.rubric, { key: `criterion_${d.rubric.length + 1}`, label: "", weight: 20 }] })}><Tr>{"Add criterion"}</Tr></Button>
                  </div>
                  <div className="space-y-2">
                    {d.rubric.map((r, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <input aria-label={tr("Criterion name")} value={r.label} onChange={(e) => update({ rubric: d.rubric.map((x, j) => (j === i ? { ...x, label: e.target.value, key: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || x.key } : x)) })} className={controlClass("light", false, "h-10 flex-1 text-sm")} placeholder={tr("e.g. Creativity")} />
                        <input aria-label={tr("Weight")} type="number" min={1} max={100} value={r.weight} onChange={(e) => update({ rubric: d.rubric.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)) })} className={controlClass("light", false, "h-10 w-20 text-sm")} />
                        <button onClick={() => update({ rubric: d.rubric.filter((_, j) => j !== i) })} className="grid size-10 place-items-center rounded-full text-ink-500 hover:bg-ink-50 hover:text-danger-500" aria-label={tr("Remove criterion")}><Trash2 className="size-4" /></button>
                      </div>
                    ))}
                  </div>
                  {issuesFor("rubric").map((i) => <p key={i.message} className="mt-2 text-[13px] text-danger-500">{i.message}</p>)}
                  <p className="mt-3 text-xs text-ink-500"><Tr>{"Judges score each criterion 0–10. Scores are weighted to 100 and averaged across judges. One prize per person."}</Tr></p>
                  <div className="mt-4"><Checkbox tone="light" checked={d.judgingConfig.panelOnly} onChange={(e) => setCfg({ panelOnly: e.target.checked })} label={tr("Only invited expert judges score (your team doesn't). Invite judges once the competition is live.")} /></div>
                </div>
              )}
              {d.judgingMethod === "hybrid" && (
                <fieldset className="rounded-2xl p-4 ring-1 ring-ink-200">
                  <legend className="px-1 text-sm font-semibold text-ink-900"><Tr>{"Weights"}</Tr></legend>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field tone="light" label={tr("Jury %")}>{(p) => <Input tone="light" {...p} type="number" min={50} max={100} value={d.judgingConfig.weights.jury} onChange={(e) => setCfg({ weights: { jury: Number(e.target.value), votes: 100 - Number(e.target.value) } })} />}</Field>
                    <Field tone="light" label={tr("Public vote %")}>{(p) => <Input tone="light" {...p} type="number" min={0} max={50} value={d.judgingConfig.weights.votes} onChange={(e) => setCfg({ weights: { votes: Number(e.target.value), jury: 100 - Number(e.target.value) } })} />}</Field>
                  </div>
                  {issuesFor("judgingConfig.weights").map((i) => <p key={i.message} className="mt-2 text-[13px] text-danger-500">{i.message}</p>)}
                  <p className="mt-2 text-xs text-ink-500"><Tr>{"The jury carries at least 50%, so a vote campaign alone can't decide the winner. Votes are scaled against the most-voted entry."}</Tr></p>
                </fieldset>
              )}
              {VOTE_METHODS.includes(d.judgingMethod) && (
                <fieldset className="rounded-2xl p-4 ring-1 ring-ink-200">
                  <legend className="px-1 text-sm font-semibold text-ink-900"><Tr>{"Voting rules"}</Tr></legend>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field tone="light" label={tr("Votes per person per day")}>{(p) => <Input tone="light" {...p} type="number" min={1} max={50} value={d.judgingConfig.voting.dailyCap} onChange={(e) => setCfg({ voting: { ...d.judgingConfig.voting, dailyCap: Number(e.target.value) } })} />}</Field>
                    <Field tone="light" label={tr("Minimum account age (days)")}>{(p) => <Input tone="light" {...p} type="number" min={1} max={365} value={d.judgingConfig.voting.minAccountAgeDays} onChange={(e) => setCfg({ voting: { ...d.judgingConfig.voting, minAccountAgeDays: Number(e.target.value) } })} />}</Field>
                  </div>
                  <p className="mt-2 text-xs text-ink-500"><Tr>{"Only accounts with a verified email can vote, once per entry. Entrants can't vote for themselves and your team can't vote. VYBE staff review suspicious voting before results can be finalised. Vote counts stay hidden until results."}</Tr></p>
                </fieldset>
              )}
              {d.judgingMethod === "objective" && (
                <fieldset className="space-y-3 rounded-2xl p-4 ring-1 ring-ink-200">
                  <legend className="px-1 text-sm font-semibold text-ink-900"><Tr>{"Measured result"}</Tr></legend>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field tone="light" label={tr("What's measured")} error={issuesFor("judgingConfig.objective.metricLabel")[0]?.message}>{(p) => <Input tone="light" {...p} value={d.judgingConfig.objective.metricLabel} maxLength={60} placeholder={tr("Fastest 5 km")} onChange={(e) => setCfg({ objective: { ...d.judgingConfig.objective, metricLabel: e.target.value } })} />}</Field>
                    <Field tone="light" label={tr("Unit")} optional>{(p) => <Input tone="light" {...p} value={d.judgingConfig.objective.unit} maxLength={20} placeholder="minutes" onChange={(e) => setCfg({ objective: { ...d.judgingConfig.objective, unit: e.target.value } })} />}</Field>
                    <Field tone="light" label={tr("Winner")}>{(p) => <Select tone="light" {...p} value={d.judgingConfig.objective.direction} onChange={(e) => setCfg({ objective: { ...d.judgingConfig.objective, direction: e.target.value as "higher" | "lower" } })}><option value="higher">{tr("Highest value")}</option><option value="lower">{tr("Lowest value")}</option></Select>}</Field>
                  </div>
                  <Field tone="light" label={tr("Evidence entrants must provide")} error={issuesFor("judgingConfig.objective.evidenceHelp")[0]?.message}>{(p) => <Textarea tone="light" {...p} value={d.judgingConfig.objective.evidenceHelp} maxLength={500} placeholder={tr("A visible stopwatch in one continuous take, or a screenshot from your fitness app.")} onChange={(e) => setCfg({ objective: { ...d.judgingConfig.objective, evidenceHelp: e.target.value } })} />}</Field>
                  <p className="text-xs text-ink-500"><Tr>{"You verify each claimed value after entries close. Only verified values can win."}</Tr></p>
                </fieldset>
              )}
              <p className="text-xs text-ink-500"><span className="font-semibold text-ink-700"><Tr>{"Tie rule:"}</Tr></span> {tieRuleText(d.judgingMethod)}</p>
            </div>
          </Panel>
        )}

        {step === 4 && (
          <Panel title={tr("Prizes")} action={<Button size="sm" variant="outline-light" disabled={d.prizes.length >= 20} icon={<Plus className="size-3.5" aria-hidden />} onClick={() => update({ prizes: [...d.prizes, blankPrize(d.prizes.filter((p) => p.kind === "rank").length + 1)] })}><Tr>{"Add prize"}</Tr></Button>}>
            {issuesFor("prizes").filter((i) => i.field === "prizes").map((i) => <Alert key={i.message} kind="warning" className="mb-4">{i.message}</Alert>)}
            <div className="space-y-4">
              {d.prizes.map((p, i) => {
                const a = p.id ? assurance.find((x) => x.id === p.id) : undefined;
                return (
                  <div key={p.id ?? `n${i}`} className="rounded-2xl bg-ink-50 p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <select aria-label={tr("Prize kind")} value={p.kind === "rank" ? `r${p.rank}` : "award"} onChange={(e) => upPrize(i, e.target.value === "award" ? { kind: "award", rank: null, awardName: p.awardName ?? "Special award" } : { kind: "rank", rank: Number(e.target.value.slice(1)), awardName: null })} className={controlClass("light", false, "h-10 w-44 text-sm font-semibold")}>
                        {Array.from({ length: 10 }, (_, k) => <option key={k} value={`r${k + 1}`}>{ordinal(k + 1)} place</option>)}
                        <option value="award">{tr("Special award")}</option>
                      </select>
                      {p.kind === "award" && <input aria-label={tr("Award name")} value={p.awardName ?? ""} onChange={(e) => upPrize(i, { awardName: e.target.value })} placeholder={tr("Best storytelling")} className={controlClass("light", !!err(`prizes.${i}.awardName`), "h-10 flex-1 text-sm")} />}
                      <button onClick={() => update({ prizes: d.prizes.filter((_, j) => j !== i) })} className="ms-auto grid size-10 place-items-center rounded-full text-ink-500 hover:bg-white hover:text-danger-500" aria-label={tr("Remove prize")}><Trash2 className="size-4" /></button>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field tone="light" label={tr("Prize")} error={err(`prizes.${i}.title`)}>{(f) => <Input tone="light" {...f} value={p.title} onChange={(e) => upPrize(i, { title: e.target.value })} placeholder={tr("Chef's table for four")} />}</Field>
                      <Field tone="light" label={tr("Type")}>{(f) => <Select tone="light" {...f} value={p.prizeType} onChange={(e) => upPrize(i, { prizeType: e.target.value as PrizeInput["prizeType"], fulfillmentMethod: e.target.value === "cash" ? "payout" : e.target.value === "physical" ? "shipping" : p.fulfillmentMethod })}>{PRIZE_TYPES.map((t) => <option key={t} value={t}><Tr>{String(PRIZE_TYPE_LABELS[t] ?? "")}</Tr></option>)}</Select>}</Field>
                      <Field tone="light" label={tr("What exactly do they get?")} error={err(`prizes.${i}.description`)} className="sm:col-span-2">{(f) => <Input tone="light" {...f} value={p.description} onChange={(e) => upPrize(i, { description: e.target.value })} />}</Field>
                      <Field tone="light" label={`Approx. value (${d.currency})`} error={err(`prizes.${i}.value`)}>{(f) => <Input tone="light" {...f} inputMode="decimal" value={p.value} onChange={(e) => upPrize(i, { value: e.target.value })} placeholder="120.00" />}</Field>
                      <Field tone="light" label={tr("Quantity")}>{(f) => <Input tone="light" {...f} type="number" min={1} max={100} value={p.quantity} onChange={(e) => upPrize(i, { quantity: Number(e.target.value) })} />}</Field>
                      <Field tone="light" label={tr("Delivered by")} error={err(`prizes.${i}.fulfillmentMethod`)}>{(f) => <Select tone="light" {...f} value={p.fulfillmentMethod} onChange={(e) => upPrize(i, { fulfillmentMethod: e.target.value as PrizeInput["fulfillmentMethod"] })}>{FULFILLMENT_METHODS.map((m) => <option key={m} value={m}><Tr>{String(FULFILLMENT_LABELS[m] ?? "")}</Tr></option>)}</Select>}</Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field tone="light" label={tr("Deliver within (days)")}>{(f) => <Input tone="light" {...f} type="number" min={1} max={120} value={p.deliveryDays} onChange={(e) => upPrize(i, { deliveryDays: Number(e.target.value) })} />}</Field>
                        <Field tone="light" label={tr("Claim window (days)")}>{(f) => <Input tone="light" {...f} type="number" min={3} max={90} value={p.claimWindowDays} onChange={(e) => upPrize(i, { claimWindowDays: Number(e.target.value) })} />}</Field>
                      </div>
                      <Field tone="light" label={tr("Taxes & fees paid by")}>{(f) => <Select tone="light" {...f} value={p.taxResponsibility} onChange={(e) => upPrize(i, { taxResponsibility: e.target.value as PrizeInput["taxResponsibility"] })}><option value="business">{tr("Your business")}</option><option value="winner">{tr("The winner")}</option><option value="not_applicable">{tr("Not applicable")}</option></Select>}</Field>
                      <Field tone="light" label={tr("Restrictions")} optional>{(f) => <Input tone="light" {...f} value={p.restrictions} onChange={(e) => upPrize(i, { restrictions: e.target.value })} placeholder={tr("e.g. Valid for 6 months; travel not included")} />}</Field>
                    </div>
                    {issuesFor(`prizes.${i}`).filter((x) => !x.field.endsWith(".assurance")).filter((x) => !["title", "value", "description", "awardName", "fulfillmentMethod"].some((k) => x.field === `prizes.${i}.${k}`)).map((x) => <p key={x.message} className="mt-2 text-[13px] text-danger-500">{x.message}</p>)}
                    {p.id && a ? assuranceRow(a.assuranceStatus, a.riskTier, () => { evidenceTarget.current = { prizeId: p.id }; fileRef.current?.click(); }, uploadingFor === p.id, evidenceFor(p.id), a.assuranceNote)
                      : <p className="mt-3 text-xs text-ink-500"><Tr>{"Save to see this prize's risk tier and assurance requirements."}</Tr></p>}
                  </div>
                );
              })}
            </div>
          </Panel>
        )}

        {step === 5 && (
          <Panel title={tr("Everyone-wins reward")}>
            <p className="mb-4 text-sm text-ink-500"><Tr>{"A guaranteed reward for every entrant who meets the criteria — up to a cap you can fund. We only say “everyone wins” when this is configured, and the cap is shown before people enter."}</Tr></p>
            <Checkbox tone="light" checked={!!d.participantReward} onChange={(e) => update({ participantReward: e.target.checked ? { title: "", description: "", rewardType: "voucher", completionCriteria: "Your entry is accepted.", unitValue: "", cap: 100, inventoryCommitted: 100, fulfillmentMethod: "email_voucher", deliveryDays: 7, redeemWithinDays: 60, terms: "" } : null })} label={tr("Offer a participant reward")} />
            {d.participantReward && (() => {
              const r = d.participantReward;
              const set = (patch: Partial<typeof r>) => update({ participantReward: { ...r, ...patch } });
              return (
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field tone="light" label={tr("Reward")} error={err("participantReward.title")}>{(f) => <Input tone="light" {...f} value={r.title} onChange={(e) => set({ title: e.target.value })} placeholder={tr("Dessert voucher")} />}</Field>
                  <Field tone="light" label={tr("Type")}>{(f) => <Select tone="light" {...f} value={r.rewardType} onChange={(e) => set({ rewardType: e.target.value as typeof r.rewardType })}><option value="voucher">{tr("Voucher / discount")}</option><option value="digital">{tr("Digital item")}</option><option value="physical">{tr("Physical item")}</option><option value="store_credit">{tr("Store credit")}</option></Select>}</Field>
                  <Field tone="light" label={tr("Exactly how to qualify")} className="sm:col-span-2" error={err("participantReward.completionCriteria")}>{(f) => <Input tone="light" {...f} value={r.completionCriteria} onChange={(e) => set({ completionCriteria: e.target.value })} />}</Field>
                  <Field tone="light" label={`Value each (${d.currency})`} error={err("participantReward.unitValue")}>{(f) => <Input tone="light" {...f} inputMode="decimal" value={r.unitValue} onChange={(e) => set({ unitValue: e.target.value })} placeholder="25.00" />}</Field>
                  <Field tone="light" label={tr("Delivered by")}>{(f) => <Select tone="light" {...f} value={r.fulfillmentMethod} onChange={(e) => set({ fulfillmentMethod: e.target.value as typeof r.fulfillmentMethod })}>{FULFILLMENT_METHODS.map((m) => <option key={m} value={m}><Tr>{String(FULFILLMENT_LABELS[m] ?? "")}</Tr></option>)}</Select>}</Field>
                  <Field tone="light" label={tr("Maximum rewards (cap)")} hint={tr("Shown to entrants")}>{(f) => <Input tone="light" {...f} type="number" min={1} value={r.cap} onChange={(e) => set({ cap: Number(e.target.value) })} />}</Field>
                  <Field tone="light" label={tr("Inventory you commit")} error={err("participantReward.inventoryCommitted")} hint={tr("Must cover the cap")}>{(f) => <Input tone="light" {...f} type="number" min={0} value={r.inventoryCommitted} onChange={(e) => set({ inventoryCommitted: Number(e.target.value) })} />}</Field>
                  <Field tone="light" label={tr("Deliver within (days)")}>{(f) => <Input tone="light" {...f} type="number" min={1} max={120} value={r.deliveryDays} onChange={(e) => set({ deliveryDays: Number(e.target.value) })} />}</Field>
                  <Field tone="light" label={tr("Redeem within (days)")}>{(f) => <Input tone="light" {...f} type="number" min={7} max={365} value={r.redeemWithinDays} onChange={(e) => set({ redeemWithinDays: Number(e.target.value) })} />}</Field>
                  <Field tone="light" label={tr("Terms")} optional className="sm:col-span-2">{(f) => <Input tone="light" {...f} value={r.terms} onChange={(e) => set({ terms: e.target.value })} />}</Field>
                  <div className="sm:col-span-2">
                    {data.reward ? assuranceRow(data.reward.assuranceStatus, data.reward.riskTier, () => { evidenceTarget.current = { reward: true }; fileRef.current?.click(); }, uploadingFor === "reward", evidenceFor(undefined, true), data.reward.assuranceNote)
                      : <p className="text-xs text-ink-500"><Tr>{"Save to see the reward's assurance requirements."}</Tr></p>}
                  </div>
                </div>
              );
            })()}
          </Panel>
        )}

        {step === 6 && (
          <>
            <Panel title={tr("Official rules preview")}>
              <ol className="list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink-700">
                {officialRules(d, businessName).map((l, i) => <li key={i}>{l}</li>)}
              </ol>
              <p className="mt-4 text-xs text-ink-500"><Tr>{"Generated from your settings and locked as version 1 when you submit. Have these reviewed for each launch country — VYBE doesn't provide legal advice."}</Tr></p>
            </Panel>
            <Panel title={tr("Launch")}>
              {launch.issues.length > 0 ? (
                <Alert kind="warning" title={`${launch.issues.length} thing${launch.issues.length === 1 ? "" : "s"} to fix before launch`}>
                  <ul className="mt-1 list-disc space-y-0.5 ps-4">{launch.issues.map((i) => <li key={i.code + i.field + i.message}><button className="text-start underline-offset-2 hover:underline" onClick={() => setStep(stepForField(i.field))}>{i.message}</button></li>)}</ul>
                </Alert>
              ) : (
                <Alert kind="success" title={tr("Ready to launch")}><Tr>{launch.requiresReview ? "Because some prizes are higher-value, VYBE will review your evidence before the competition goes live." : "It will go live at the start time."}</Tr></Alert>
              )}
              <div className="mt-5 space-y-3">
                <Checkbox tone="light" checked={confirm.holdsPrizes} onChange={(e) => setConfirm({ ...confirm, holdsPrizes: e.target.checked })} label={tr("I confirm my business has, or has funded, every prize and the full participant-reward cap.")} />
                <Checkbox tone="light" checked={confirm.legalAuthority} onChange={(e) => setConfirm({ ...confirm, legalAuthority: e.target.checked })} label={tr("I confirm my business has the legal authority to run this promotion in every selected country.")} />
                <Checkbox tone="light" checked={confirm.rulesAccurate} onChange={(e) => setConfirm({ ...confirm, rulesAccurate: e.target.checked })} label={tr("I confirm the official rules above are accurate and complete.")} />
              </div>
              <Button className="mt-5" size="lg" loading={submitting} disabled={!launch.ready || !Object.values(confirm).every(Boolean) || !data.permissions.canManage} onClick={submit}>
                <Tr>{launch.requiresReview ? "Submit for review" : "Launch competition"}</Tr>
              </Button>
            </Panel>
          </>
        )}

        {step < 6 && data.permissions.canManage && (
          <div className="flex items-center justify-between">
            <Button variant="ghost" className="text-ink-600" disabled={step === 0} onClick={() => setStep(step - 1)}><Tr>{"Back"}</Tr></Button>
            <div className="flex gap-2">
              <Button variant="outline-light" loading={saving} disabled={!dirty} onClick={() => save()}><Tr>{dirty ? "Save" : "Saved"}</Tr></Button>
              <Button loading={saving} onClick={() => save(step + 1)}><Tr>{"Save & continue"}</Tr></Button>
            </div>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={tr("Upload assurance evidence")} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onEvidence(f); e.target.value = ""; }} />
      </div>

      {/* sidebar: launch checklist & liability */}
      <aside className="space-y-4 xl:sticky xl:top-8 xl:self-start">
        <Panel title={tr("Launch checklist")}>
          {launch.ready ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-success-500"><CheckCircle2 className="size-5" aria-hidden /><Tr>{"Everything required is in place"}</Tr></p>
          ) : (
            <ul className="space-y-2">
              {launch.issues.slice(0, 8).map((i) => (
                <li key={i.code + i.field + i.message}>
                  <button onClick={() => setStep(stepForField(i.field))} className="flex gap-2 text-start text-[13px] leading-snug text-ink-700 hover:text-ink-950">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning-500" aria-hidden />{i.message}
                  </button>
                </li>
              ))}
              {launch.issues.length > 8 && <li className="text-xs text-ink-500">+{launch.issues.length - 8}{" "}<Tr>{"more"}</Tr></li>}
            </ul>
          )}
          {dirty && <p className="mt-3 text-xs text-ink-400"><Tr>{"Save to refresh the checklist."}</Tr></p>}
        </Panel>
        <Panel title={tr("Prize liability")}>
          <ul className="space-y-2 text-sm">
            {launch.liability.lines.map((l) => (
              <li key={l.label} className="flex items-start justify-between gap-3">
                <span className="text-ink-700"><Tr>{String(l.label ?? "")}</Tr>{l.quantity > 1 ? ` ×${l.quantity.toLocaleString("en")}` : ""}</span>
                <span className="shrink-0 text-end font-semibold text-ink-900 tabular-nums">{formatMoney(l.totalMinor, d.currency)}<span className="block text-[11px] font-normal text-ink-400"><Tr>{l.tier}</Tr></span></span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-ink-100 pt-3 text-sm font-semibold"><span><Tr>{"Maximum total"}</Tr></span><span className="tabular-nums">{formatMoney(launch.liability.totalMinor, d.currency)}</span></p>
          <p className="mt-2 text-xs text-ink-500"><Tr>{"Includes the full participant-reward cap. This is what you're committing to before launch."}</Tr></p>
        </Panel>
      </aside>
    </div>
  );
}
