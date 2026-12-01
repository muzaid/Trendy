"use client";

import { CITIES, creatorProfileSchema, formatMoney, fromMinor, toMinor } from "@vybe/domain";
import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category, VideoDto } from "@/lib/types";
import type { BriefDto, CreatorProfileDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function ProfileForm({ profile, categories, videos, country }: { profile: CreatorProfileDto | null; categories: Category[]; videos: VideoDto[]; country: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({
    headline: profile?.headline ?? "", categories: profile?.categories ?? [], city: profile?.city ?? "", availability: profile?.availability ?? "open",
    ratesNote: profile?.ratesNote ?? "", portfolioVideoIds: profile?.portfolioVideoIds ?? [], shareAudienceMetrics: profile?.shareAudienceMetrics ?? false, status: profile?.status ?? "active",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toggle = <T,>(list: T[], x: T, max: number) => (list.includes(x) ? list.filter((y) => y !== x) : list.length < max ? [...list, x] : list);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = creatorProfileSchema.safeParse({ ...v, city: v.city || null, ratesNote: v.ratesNote.trim() || null });
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({}); setSaving(true);
    try { await api("/me/creator", { method: "PUT", body: parsed.data }); toast("success", profile ? "Profile saved" : "You're set up as a creator"); router.refresh(); }
    catch (err) { if (err instanceof ApiError) setErrors(err.fieldErrors()); toast("error", err instanceof ApiError ? err.message : "Couldn't save"); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-5 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10">
      <Field label={tr("Headline")} error={errors.headline} hint={tr("What you make and for whom")}>{(p) => <Input {...p} value={v.headline} onChange={(e) => setV({ ...v, headline: e.target.value })} maxLength={140} />}</Field>
      <fieldset>
        <legend className="text-sm font-medium text-ink-100"><Tr>{"Categories"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"(up to 5)"}</Tr></span></legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {categories.map((c) => (
            <button key={c.slug} type="button" aria-pressed={v.categories.includes(c.slug)} onClick={() => setV({ ...v, categories: toggle(v.categories, c.slug, 5) })}
              className={clsx("rounded-full px-3 py-1.5 text-sm ring-1", v.categories.includes(c.slug) ? "bg-white font-semibold text-ink-950 ring-white" : "text-ink-200 ring-white/15 hover:ring-white/40")}><bdi>{c.name}</bdi></button>
          ))}
        </div>
        {errors.categories && <p className="mt-1 text-[13px] font-medium text-danger-500" role="alert">{errors.categories}</p>}
      </fieldset>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={tr("City")} optional error={errors.city}>{(p) => <Select {...p} value={v.city} onChange={(e) => setV({ ...v, city: e.target.value })}><option value="">{tr("Not shown")}</option>{CITIES.filter((c) => c.country === country).map((c) => <option key={c.id} value={c.id}><bdi>{c.name}</bdi></option>)}</Select>}</Field>
        <Field label={tr("Availability")}>{(p) => <Select {...p} value={v.availability} onChange={(e) => setV({ ...v, availability: e.target.value as typeof v.availability })}><option value="open">{tr("Open to work")}</option><option value="limited">{tr("Limited")}</option><option value="closed">{tr("Not taking work")}</option></Select>}</Field>
      </div>
      <Field label={tr("Rates")} optional hint={tr("A guide, e.g. “From AED 500 per video”. Payments don't run through VYBE yet.")}>{(p) => <Input {...p} value={v.ratesNote} onChange={(e) => setV({ ...v, ratesNote: e.target.value })} maxLength={120} />}</Field>
      <fieldset>
        <legend className="text-sm font-medium text-ink-100"><Tr>{"Portfolio"}</Tr>{" "}<span className="font-normal text-ink-400"><Tr>{"(up to 6 of your public videos)"}</Tr></span></legend>
        {videos.length === 0 ? <p className="mt-1 text-sm text-ink-400"><Tr>{"Post a public video to add it here."}</Tr></p> : (
          <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
            {videos.map((x) => (
              <button key={x.id} type="button" aria-pressed={v.portfolioVideoIds.includes(x.id)} title={x.caption} onClick={() => setV({ ...v, portfolioVideoIds: toggle(v.portfolioVideoIds, x.id, 6) })}
                className={clsx("h-28 w-16 shrink-0 overflow-hidden rounded-xl ring-2", v.portfolioVideoIds.includes(x.id) ? "ring-volt-400" : "ring-transparent opacity-70 hover:opacity-100")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {x.posterUrl ? <img src={x.posterUrl} alt={tr(x.caption || "Your video")} className="size-full object-cover" /> : <span className="sr-only"><bdi>{x.caption}</bdi></span>}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      <Checkbox label={tr("Show my views and likes (last 90 days) to businesses")} checked={v.shareAudienceMetrics} onChange={(e) => setV({ ...v, shareAudienceMetrics: e.target.checked })} />
      {profile && <Checkbox label={tr("Pause my profile (hide me from the creator directory)")} checked={v.status === "paused"} onChange={(e) => setV({ ...v, status: e.target.checked ? "paused" : "active" })} />}
      <Button type="submit" loading={saving}><Tr>{profile ? "Save profile" : "Become a creator"}</Tr></Button>
    </form>
  );
}

export function ApplyButton({ brief }: { brief: BriefDto }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [pitch, setPitch] = useState("");
  const [fee, setFee] = useState(fromMinor(brief.feeMinMinor, brief.currency));
  const [busy, setBusy] = useState(false);
  async function apply() {
    setBusy(true);
    try { await api(`/briefs/${brief.id}/apply`, { method: "POST", body: { pitch, proposedFeeMinor: toMinor(fee, brief.currency) } }); toast("success", tr("Application sent")); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't apply"); }
    finally { setBusy(false); }
  }
  if (!open) return <Button onClick={() => setOpen(true)}><Tr>{"Apply"}</Tr></Button>;
  return (
    <div className="space-y-3">
      <Field label={tr("Why you're a good fit")}>{(p) => <Textarea {...p} rows={4} value={pitch} onChange={(e) => setPitch(e.target.value)} maxLength={2000} />}</Field>
      <Field label={`Your fee (${brief.currency})`} hint={`Their range: ${formatMoney(brief.feeMinMinor, brief.currency)} – ${formatMoney(brief.feeMaxMinor, brief.currency)}`}>{(p) => <Input {...p} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} className="max-w-40" />}</Field>
      <div className="flex gap-2"><Button loading={busy} disabled={pitch.trim().length < 30} onClick={apply}><Tr>{"Send application"}</Tr></Button><Button variant="ghost" onClick={() => setOpen(false)}><Tr>{"Cancel"}</Tr></Button></div>
    </div>
  );
}

export function JoinOffer({ offerId }: { offerId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="secondary" loading={busy} onClick={async () => {
      setBusy(true);
      try { const r = await api<{ link: { code: string; status: string } }>(`/affiliate-offers/${offerId}/join`, { method: "POST" }); toast("success", r.link.status === "approved" ? `Your code: ${r.link.code}` : "Request sent to the business"); router.refresh(); }
      catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't join"); }
      finally { setBusy(false); }
    }}><Tr>{"Get my code"}</Tr></Button>
  );
}
