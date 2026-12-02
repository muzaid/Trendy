"use client";

import { briefSchema, collabInviteSchema, fromMinor, SUPPORTED_CURRENCIES, toMinor } from "@vybe/domain";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category } from "@/lib/types";
import type { ApplicationDto, BriefDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const errs = (issues: { path: PropertyKey[]; message: string }[]) => Object.fromEntries(issues.map((i) => [String(i.path[0]), i.message]));
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const endOfDay = (d: string) => new Date(`${d}T23:59:00`).toISOString();

function Deliverables({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const tr = useTr();
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink-800"><Tr>{"Deliverables"}</Tr></legend>
      <div className="mt-2 space-y-2">
        {value.map((d, i) => (
          <div key={i} className="flex gap-2">
            <Input tone="light" aria-label={`Deliverable ${i + 1}`} value={d} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} placeholder={tr("One 45-second video, marked Paid partnership")} />
            {value.length > 1 && <button type="button" aria-label={`Remove deliverable ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded-full p-2 text-ink-500 hover:bg-ink-100"><Trash2 className="size-4" aria-hidden /></button>}
          </div>
        ))}
        {value.length < 10 && <Button type="button" size="sm" variant="outline-light" icon={<Plus className="size-4" aria-hidden />} onClick={() => onChange([...value, ""])}><Tr>{"Add deliverable"}</Tr></Button>}
      </div>
    </fieldset>
  );
}

export function BriefForm({ businessId, categories, country }: { businessId: string; categories: Category[]; country: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({ title: "", description: "", deliverables: "", category: "", currency: "USD", feeMin: "", feeMax: "", usageRights: "", applyBy: inDays(14), localOnly: true });
  const [e, setE] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    const body = {
      title: v.title, description: v.description, deliverables: v.deliverables, categories: v.category ? [v.category] : [], countries: v.localOnly ? [country] : [],
      currency: v.currency, feeMinMinor: toMinor(v.feeMin, v.currency) ?? -1, feeMaxMinor: toMinor(v.feeMax, v.currency) ?? -1, usageRights: v.usageRights, applyBy: endOfDay(v.applyBy),
    };
    const parsed = briefSchema.safeParse(body);
    if (!parsed.success) { setE(errs(parsed.error.issues)); return; }
    setE({}); setBusy(true);
    try { await api(`/businesses/${businessId}/briefs`, { method: "POST", body: parsed.data }); toast("success", tr("Brief published")); router.refresh(); setV({ ...v, title: "", description: "", deliverables: "" }); }
    catch (err) { if (err instanceof ApiError) setE(err.fieldErrors()); toast("error", err instanceof ApiError ? err.message : "Couldn't publish"); }
    finally { setBusy(false); }
  }
  const set = (k: keyof typeof v) => (ev: { target: { value: string } }) => setV({ ...v, [k]: ev.target.value });
  return (
    <form onSubmit={save} noValidate className="space-y-3">
      <Field tone="light" label={tr("Title")} error={e.title}>{(p) => <Input {...p} tone="light" value={v.title} onChange={set("title")} />}</Field>
      <Field tone="light" label={tr("What's the campaign?")} error={e.description}>{(p) => <Textarea {...p} tone="light" rows={3} value={v.description} onChange={set("description")} />}</Field>
      <Field tone="light" label={tr("Deliverables")} error={e.deliverables}>{(p) => <Input {...p} tone="light" value={v.deliverables} onChange={set("deliverables")} placeholder={tr("1–2 videos, 30–60 seconds")} />}</Field>
      <Field tone="light" label={tr("Usage rights")} error={e.usageRights} hint={tr("How and how long you'll use the content")}>{(p) => <Input {...p} tone="light" value={v.usageRights} onChange={set("usageRights")} placeholder={tr("Shared on our VYBE profile for 6 months, credited")} />}</Field>
      <div className="grid grid-cols-3 gap-2">
        <Field tone="light" label={tr("Currency")}>{(p) => <Select {...p} tone="light" value={v.currency} onChange={set("currency")}>{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field tone="light" label={tr("Fee from")} error={e.feeMinMinor}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={v.feeMin} onChange={set("feeMin")} />}</Field>
        <Field tone="light" label={tr("Fee up to")} error={e.feeMaxMinor}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={v.feeMax} onChange={set("feeMax")} />}</Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field tone="light" label={tr("Category")} optional>{(p) => <Select {...p} tone="light" value={v.category} onChange={set("category")}><option value="">{tr("Any")}</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{tr(c.name)}</option>)}</Select>}</Field>
        <Field tone="light" label={tr("Apply by")} error={e.applyBy}>{(p) => <Input {...p} tone="light" type="date" value={v.applyBy} onChange={set("applyBy")} />}</Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" checked={v.localOnly} onChange={(ev) => setV({ ...v, localOnly: ev.target.checked })} className="size-4 accent-ink-900" /><Tr>{"Only creators in my country"}</Tr></label>
      <Button type="submit" loading={busy}><Tr>{"Publish brief"}</Tr></Button>
    </form>
  );
}

export function ApplicationActions({ application: a, brief }: { application: ApplicationDto; brief: BriefDto }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [offer, setOffer] = useState(false);
  const [fee, setFee] = useState(fromMinor(a.proposedFeeMinor, brief.currency));
  const [due, setDue] = useState(inDays(14));
  const [deliverables, setDeliverables] = useState([brief.deliverables]);
  const [busy, setBusy] = useState<string | null>(null);
  async function call(key: string, path: string, body?: object, ok?: string) {
    setBusy(key);
    try { await api(path, { method: "POST", body }); if (ok) toast("success", ok); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  }
  if (!offer) return (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" onClick={() => setOffer(true)}><Tr>{"Offer a collaboration"}</Tr></Button>
      {a.status === "submitted" && <Button size="sm" variant="outline-light" loading={busy === "s"} onClick={() => call("s", `/applications/${a.id}/shortlist`, undefined, "Shortlisted")}><Tr>{"Shortlist"}</Tr></Button>}
      <Button size="sm" variant="ghost" loading={busy === "d"} onClick={() => call("d", `/applications/${a.id}/decline`, undefined, "Declined")}><Tr>{"Decline"}</Tr></Button>
    </div>
  );
  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-ink-50 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field tone="light" label={`Fee (${brief.currency})`}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />}</Field>
        <Field tone="light" label={tr("Due")}>{(p) => <Input {...p} tone="light" type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
      </div>
      <Deliverables value={deliverables} onChange={setDeliverables} />
      <div className="flex gap-2">
        <Button size="sm" loading={busy === "a"} onClick={() => call("a", `/applications/${a.id}/accept`, { feeMinor: toMinor(fee, brief.currency), dueAt: endOfDay(due), deliverables: deliverables.filter((d) => d.trim()) }, "Offer sent — the creator needs to accept")}><Tr>{"Send offer"}</Tr></Button>
        <Button size="sm" variant="ghost" onClick={() => setOffer(false)}><Tr>{"Cancel"}</Tr></Button>
      </div>
    </div>
  );
}

export function InviteForm({ businessId, currency: defaultCurrency }: { businessId: string; currency: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({ creatorHandle: "", title: "", brief: "", currency: defaultCurrency, fee: "", usageRights: "", due: inDays(14) });
  const [deliverables, setDeliverables] = useState([""]);
  const [e, setE] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (ev: { target: { value: string } }) => setV({ ...v, [k]: ev.target.value });
  async function send(ev: React.FormEvent) {
    ev.preventDefault();
    const body = { creatorHandle: v.creatorHandle.replace(/^@/, ""), title: v.title, brief: v.brief, currency: v.currency, feeMinor: toMinor(v.fee, v.currency) ?? -1, usageRights: v.usageRights, dueAt: endOfDay(v.due), deliverables: deliverables.filter((d) => d.trim()) };
    const parsed = collabInviteSchema.safeParse(body);
    if (!parsed.success) { setE(errs(parsed.error.issues)); return; }
    setE({}); setBusy(true);
    try { const r = await api<{ collaboration: { id: string } }>(`/businesses/${businessId}/collaborations`, { method: "POST", body: parsed.data }); toast("success", tr("Invitation sent")); router.push(`?collab=${r.collaboration.id}`); }
    catch (err) { if (err instanceof ApiError) setE(err.fieldErrors()); toast("error", err instanceof ApiError ? err.message : "Couldn't send"); setBusy(false); }
  }
  return (
    <form onSubmit={send} noValidate className="max-w-2xl space-y-3">
      <Field tone="light" label={tr("Creator's handle")} error={e.creatorHandle} hint={tr("Find creators in the directory")}>{(p) => <Input {...p} tone="light" value={v.creatorHandle} onChange={set("creatorHandle")} placeholder="@sofia.eats" />}</Field>
      <Field tone="light" label={tr("Title")} error={e.title}>{(p) => <Input {...p} tone="light" value={v.title} onChange={set("title")} />}</Field>
      <Field tone="light" label={tr("Brief")} error={e.brief}>{(p) => <Textarea {...p} tone="light" rows={3} value={v.brief} onChange={set("brief")} />}</Field>
      <div className="grid grid-cols-3 gap-2">
        <Field tone="light" label={tr("Currency")}>{(p) => <Select {...p} tone="light" value={v.currency} onChange={set("currency")}>{SUPPORTED_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field tone="light" label={tr("Fee")} error={e.feeMinor}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={v.fee} onChange={set("fee")} />}</Field>
        <Field tone="light" label={tr("Due")} error={e.dueAt}>{(p) => <Input {...p} tone="light" type="date" value={v.due} onChange={set("due")} />}</Field>
      </div>
      <Field tone="light" label={tr("Usage rights")} error={e.usageRights}>{(p) => <Input {...p} tone="light" value={v.usageRights} onChange={set("usageRights")} placeholder={tr("Shared on our VYBE profile for 3 months, credited")} />}</Field>
      <Deliverables value={deliverables} onChange={setDeliverables} />
      {e.deliverables && <p className="text-[13px] font-medium text-danger-500" role="alert">{e.deliverables}</p>}
      <Button type="submit" loading={busy}><Tr>{"Send invitation"}</Tr></Button>
    </form>
  );
}
