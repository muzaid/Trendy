"use client";

import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ManagedReview } from "./page";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function Stars({ n, className }: { n: number; className?: string }) {
  return (
    <span className={className} role="img" aria-label={`${n} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`inline size-4 ${i <= n ? "fill-gold-400 text-gold-500" : "text-ink-300"}`} aria-hidden />)}
    </span>
  );
}

export function SectionToggles({ businessId, sections, hidden, canEdit }: { businessId: string; sections: { key: string; label: string; help: string; hideable: boolean }[]; hidden: string[]; canEdit: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [h, setH] = useState(new Set(hidden));
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    try { await api(`/businesses/${businessId}/passport`, { method: "PUT", body: { hidden: [...h] } }); toast("success", tr("Passport updated")); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); }
    finally { setSaving(false); }
  }
  return (
    <fieldset disabled={!canEdit} className="space-y-3">
      {sections.map((s) => (
        <div key={s.key}>
          <Checkbox tone="light" label={s.label} checked={!h.has(s.key)} disabled={!s.hideable}
            onChange={(e) => { const n = new Set(h); if (e.target.checked) n.delete(s.key); else n.add(s.key); setH(n); }} />
          <p className="ms-7 text-xs text-ink-600"><Tr>{s.help}</Tr></p>
        </div>
      ))}
      {canEdit ? <Button loading={saving} onClick={save}><Tr>{"Save"}</Tr></Button> : <p className="text-xs text-ink-600"><Tr>{"Only people who can edit the business profile can change this."}</Tr></p>}
    </fieldset>
  );
}

export function ReviewReplies({ reviews }: { reviews: ManagedReview[] }) {
  if (!reviews.length) return <p className="text-sm text-ink-600"><Tr>{"No reviews yet."}</Tr></p>;
  return <ul className="divide-y divide-ink-100">{reviews.map((r) => <Item key={r.id} r={r} />)}</ul>;
}

function Item({ r }: { r: ManagedReview }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try { await api(`/reviews/${r.id}/reply`, { method: "POST", body: { reply } }); toast("success", tr("Reply posted")); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't post"); }
    finally { setBusy(false); }
  }
  return (
    <li className="py-4 text-sm">
      <p className="flex flex-wrap items-center gap-2"><Stars n={r.rating} /><span className="font-semibold text-ink-950">{r.author}</span><span className="text-xs text-ink-600">{r.verified} · <LocalTime iso={r.createdAt} style="date" /></span>
        {r.status === "held" && <span className="rounded-full bg-warning-500/15 px-2 py-0.5 text-xs font-semibold text-warning-500"><Tr>{"Being checked — not public yet"}</Tr></span>}</p>
      {r.body && <p className="mt-1 text-ink-800">{r.body}</p>}
      {r.businessReply ? <p className="mt-2 rounded-xl bg-ink-50 p-3 text-ink-700"><strong><Tr>{"Your reply:"}</Tr></strong> {r.businessReply}</p> : r.status === "visible" && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
          <Textarea tone="light" rows={2} aria-label={`Reply to ${r.author}`} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={tr("Thank them, or explain what you'll change")} className="flex-1" />
          <Button size="sm" loading={busy} disabled={reply.trim().length < 2} onClick={send}><Tr>{"Reply"}</Tr></Button>
        </div>
      )}
    </li>
  );
}
