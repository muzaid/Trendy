"use client";

import { affiliateOfferSchema } from "@vybe/domain";
import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";
import type { OfferDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

function useCall() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function call<T>(key: string, method: "POST" | "PATCH", path: string, body?: object, ok?: string): Promise<T | null> {
    setBusy(key);
    try { const r = await api<T>(path, { method, body }); if (ok) toast("success", ok); router.refresh(); return r; }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); return null; }
    finally { setBusy(null); }
  }
  return { busy, call };
}

export function OfferForm({ businessId, products }: { businessId: string; products: ProductDto[] }) {
  const tr = useTr();
  const { busy, call } = useCall();
  const [v, setV] = useState({ title: "", description: "", pct: "10", attributionDays: 30, holdDays: 30, productId: "", autoApprove: true, terms: "" });
  const [e, setE] = useState<Record<string, string>>({});
  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    const body = { title: v.title, description: v.description, commissionBps: Math.round(Number(v.pct) * 100), attributionDays: v.attributionDays, holdDays: v.holdDays, productIds: v.productId ? [v.productId] : [], autoApprove: v.autoApprove, terms: v.terms };
    const parsed = affiliateOfferSchema.safeParse(body);
    if (!parsed.success) { setE(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setE({});
    if (await call("save", "POST", `/businesses/${businessId}/affiliate-offers`, parsed.data, "Offer published")) setV({ ...v, title: "", description: "", terms: "" });
  }
  return (
    <form onSubmit={save} noValidate className="space-y-3">
      <p className="text-sm font-semibold text-ink-900"><Tr>{"New offer"}</Tr></p>
      <Field tone="light" label={tr("Title")} error={e.title}>{(p) => <Input {...p} tone="light" value={v.title} onChange={(ev) => setV({ ...v, title: ev.target.value })} placeholder={tr("10% on the Trail Shell")} />}</Field>
      <div className="grid grid-cols-3 gap-2">
        <Field tone="light" label={tr("Commission %")} error={e.commissionBps}>{(p) => <Input {...p} tone="light" inputMode="decimal" value={v.pct} onChange={(ev) => setV({ ...v, pct: ev.target.value })} />}</Field>
        <Field tone="light" label={tr("Window (days)")}>{(p) => <Input {...p} tone="light" type="number" min={1} max={90} value={v.attributionDays} onChange={(ev) => setV({ ...v, attributionDays: Number(ev.target.value) || 1 })} />}</Field>
        <Field tone="light" label={tr("Hold (days)")} hint={tr("Returns window")}>{(p) => <Input {...p} tone="light" type="number" min={0} max={120} value={v.holdDays} onChange={(ev) => setV({ ...v, holdDays: Number(ev.target.value) || 0 })} />}</Field>
      </div>
      <Field tone="light" label={tr("Products")}>{(p) => <Select {...p} tone="light" value={v.productId} onChange={(ev) => setV({ ...v, productId: ev.target.value })}><option value="">{tr("Whole catalog")}</option>{products.map((x) => <option key={x.id} value={x.id}><Tr>{String(x.title ?? "")}</Tr></option>)}</Select>}</Field>
      <Field tone="light" label={tr("Terms")} error={e.terms} hint={tr("What counts as a sale, returns, when commission is confirmed")}>{(p) => <Textarea {...p} tone="light" rows={3} value={v.terms} onChange={(ev) => setV({ ...v, terms: ev.target.value })} />}</Field>
      <Checkbox tone="light" label={tr("Approve creators automatically")} checked={v.autoApprove} onChange={(ev) => setV({ ...v, autoApprove: ev.target.checked })} />
      <Button type="submit" loading={busy === "save"}><Tr>{"Publish offer"}</Tr></Button>
    </form>
  );
}

export function OfferStatus({ offer }: { offer: OfferDto }) {
  const { busy, call } = useCall();
  const next = offer.status === "active" ? "paused" : "active";
  if (offer.status === "ended") return <span className="text-xs text-ink-600"><Tr>{"Ended"}</Tr></span>;
  return <Button size="sm" variant="outline-light" loading={!!busy} onClick={() => call("s", "PATCH", `/affiliate-offers/${offer.id}`, { status: next }, next === "paused" ? "Offer paused" : "Offer active")}><Tr>{offer.status === "active" ? "Pause" : "Resume"}</Tr></Button>;
}

export function LinkDecision({ id }: { id: string }) {
  const { busy, call } = useCall();
  return (
    <span className="flex gap-1">
      <Button size="sm" loading={busy === "a"} onClick={() => call("a", "POST", `/affiliate-links/${id}/approve`, undefined, "Approved")}><Tr>{"Approve"}</Tr></Button>
      <Button size="sm" variant="ghost" loading={busy === "r"} onClick={() => call("r", "POST", `/affiliate-links/${id}/reject`, undefined, "Rejected")}><Tr>{"Reject"}</Tr></Button>
    </span>
  );
}

export function PostbackKey({ businessId, current, canManage }: { businessId: string; current: { lastFour: string; createdAt: string } | null; canManage: boolean }) {
  const { busy, call } = useCall();
  const [secret, setSecret] = useState<string | null>(null);
  return (
    <div className="space-y-2 text-sm">
      <p className="text-ink-700"><Tr>{current ? <><Tr>{"Signing secret ending"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">…{current.lastFour}</code><Tr>{", created"}</Tr>{" "}{new Date(current.createdAt).toLocaleDateString()}.</> : "No signing secret yet."}</Tr></p>
      {secret && (
        <div className="rounded-2xl bg-warning-500/10 p-3 ring-1 ring-warning-500/30" role="status">
          <p className="font-semibold text-ink-900"><Tr>{"Copy this now — it won't be shown again:"}</Tr></p>
          <code className="mt-1 block break-all text-xs text-ink-900">{secret}</code>
        </div>
      )}
      {canManage ? (
        <Button size="sm" variant="outline-light" icon={<KeyRound className="size-4" aria-hidden />} loading={!!busy}
          onClick={async () => { if (current && !window.confirm("Replace the current secret? Postbacks signed with the old one will stop working.")) return; const r = await call<{ secret: string }>("k", "POST", `/businesses/${businessId}/postback-key`); if (r) setSecret(r.secret); }}>
          <Tr>{current ? "Rotate secret" : "Create signing secret"}</Tr>
        </Button>
      ) : <p className="text-xs text-ink-600"><Tr>{"Only owners and admins can create or rotate the secret."}</Tr></p>}
    </div>
  );
}
