"use client";

import { formatMoney, getCountry, ordinal } from "@vybe/domain";
import { CheckCircle2, ExternalLink, FileImage, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { LocalTime } from "@/components/ui/local-time";

export interface QueueItem {
  id: string; title: string; status: string; submittedAt: string; startAt: string; endAt: string; currency: string; liabilityMinor: number; riskTier: string;
  participants: number;
  places: { limit: number; taken: number; left: number; full: boolean } | null;
  business: { id: string; name: string; slug: string; verificationStatus: "unverified" | "pending" | "verified" | "rejected"; country: string };
  prizes: { id: string; title: string; rank: number | null; awardName: string | null; prizeType: string; valueMinor: number; quantity: number; riskTier: string; assuranceStatus: string; fulfillmentMethod: string }[];
  reward: { id: string; title: string; cap: number; inventoryCommitted: number; unitValueMinor: number; riskTier: string; assuranceStatus: string } | null;
  evidence: { id: string; prizeId: string | null; rewardId: string | null; evidenceType: string; note: string; createdAt: string; url: string }[];
}

export function ReviewQueue({ items }: { items: QueueItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "reject") {
    setBusy(`${id}:${decision}`);
    try {
      const r = await api<{ status: string }>(`/admin/competitions/${id}/review`, { method: "POST", body: { decision, note: notes[id] ?? "", rejectTargets: targets[id] ?? [] } });
      toast("success", decision === "approve" ? `Approved — competition is now ${r.status}` : "Sent back to the business");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't record the decision");
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0) {
    return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="Queue is clear">No competitions are waiting for review.</EmptyState>;
  }

  return (
    <div className="mt-8 space-y-6">
      {items.map((c) => {
        const toggle = (t: string) => setTargets((s) => ({ ...s, [c.id]: (s[c.id] ?? []).includes(t) ? (s[c.id] ?? []).filter((x) => x !== t) : [...(s[c.id] ?? []), t] }));
        const lines = [
          ...c.prizes.map((p) => ({ key: p.id, label: p.rank ? `${ordinal(p.rank)} — ${p.title}` : `${p.awardName} — ${p.title}`, value: p.valueMinor * p.quantity, tier: p.riskTier, status: p.assuranceStatus, files: c.evidence.filter((e) => e.prizeId === p.id) })),
          ...(c.reward ? [{ key: "reward", label: `Participant reward — ${c.reward.title} (cap ${c.reward.cap.toLocaleString("en")}, inventory ${c.reward.inventoryCommitted.toLocaleString("en")})`, value: c.reward.unitValueMinor * c.reward.cap, tier: c.reward.riskTier, status: c.reward.assuranceStatus, files: c.evidence.filter((e) => e.rewardId) }] : []),
        ];
        return (
          <Panel key={c.id}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm text-ink-500">{c.business.name} · {getCountry(c.business.country)?.name}<VerificationBadge status={c.business.verificationStatus} /></p>
                <h2 className="mt-1 font-display text-xl font-bold text-ink-950">{c.title}</h2>
                <p className="text-sm text-ink-500">Submitted <LocalTime iso={c.submittedAt} style="relative" /> · runs <LocalTime iso={c.startAt} style="date" /> – <LocalTime iso={c.endAt} style="date" /></p>
              </div>
              <div className="text-end">
                <p className="text-xs text-ink-500">Maximum liability</p>
                <p className="font-display text-2xl font-bold">{formatMoney(c.liabilityMinor, c.currency)}</p>
                <Badge tone={c.riskTier === "high" ? "danger" : c.riskTier === "medium" ? "warning" : "neutral"}>{c.riskTier} risk</Badge>
              </div>
            </div>
            <table className="mt-5 w-full text-start text-sm">
              <thead className="text-xs text-ink-500 uppercase"><tr><th scope="col" className="pb-2">Item</th><th scope="col" className="pb-2 pe-3 text-end">Value</th><th scope="col" className="pb-2">Tier</th><th scope="col" className="pb-2">Evidence</th><th scope="col" className="pb-2">Reject?</th></tr></thead>
              <tbody className="divide-y divide-ink-100">
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td className="py-2.5 pe-3 text-ink-800">{l.label}</td>
                    <td className="py-2.5 pe-3 text-end tabular-nums">{formatMoney(l.value, c.currency)}</td>
                    <td className="py-2.5 pe-3"><Badge tone={l.tier === "high" ? "danger" : l.tier === "medium" ? "warning" : "neutral"}>{l.tier}</Badge></td>
                    <td className="py-2.5 pe-3">
                      {l.tier === "low" ? <span className="text-xs text-ink-400">Declaration only</span> : l.files.length === 0 ? <span className="text-xs font-semibold text-danger-500">Missing</span> : (
                        <span className="flex flex-wrap gap-1.5">
                          {l.files.map((f) => <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md bg-ink-50 px-2 py-1 text-xs ring-1 ring-ink-200 hover:bg-ink-100"><FileImage className="size-3.5" aria-hidden />{f.evidenceType.replace("_", " ")}<ExternalLink className="size-3" aria-hidden /></a>)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5">{l.tier !== "low" && <input type="checkbox" aria-label={`Reject evidence for ${l.label}`} checked={(targets[c.id] ?? []).includes(l.key)} onChange={() => toggle(l.key)} className="size-4 accent-ink-900" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="mt-5 block">
              <span className="text-sm font-medium text-ink-800">Note to the business</span>
              <Textarea tone="light" value={notes[c.id] ?? ""} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} className="mt-1 min-h-20" placeholder="Required when sending back: say exactly what's missing." />
            </label>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button loading={busy === `${c.id}:approve`} disabled={!!busy} icon={<ShieldCheck className="size-4" aria-hidden />} onClick={() => decide(c.id, "approve")}>Approve & verify evidence</Button>
              <Button variant="outline-light" loading={busy === `${c.id}:reject`} disabled={!!busy || (notes[c.id] ?? "").trim().length < 10} onClick={() => decide(c.id, "reject")}>Send back with note</Button>
              <Link href={`/c/${c.id}`} className="ms-auto text-sm font-semibold text-ink-600 hover:text-ink-950">Preview public page →</Link>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
