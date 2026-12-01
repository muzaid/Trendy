"use client";

import { DISPUTE_REASONS } from "@vybe/domain";
import { CheckCircle2, Snowflake } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Timeline } from "@/components/fulfillment/timeline";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { METHOD_LABEL, type CaseEvent } from "@/lib/fulfillment-types";

export interface OpsCase {
  id: string; status: string; method: string; kind: string; evidenceLevel: string | null; dueAt: string | null; deliveredAt: string | null; overdueSince: string | null;
  carrier: string | null; trackingNumber: string | null;
  dispute: { reason: string; details: string; openedAt: string } | null;
  business: { id: string; name: string; slug: string }; competitionTitle: string; winner: { displayName: string | null; handle: string | null };
  events: CaseEvent[];
}
export interface FrozenBiz { id: string; name: string; slug: string; frozenAt: string; reason: string | null; metrics: { unresolvedOverdue: number; openDisputes: number; disputesUpheld90d: number } | null }

const OUTCOMES = [
  { key: "delivered_confirmed", label: "Delivery confirmed — close (verified by VYBE)" },
  { key: "redeliver", label: "Upheld — sponsor must deliver again" },
  { key: "sponsor_at_fault_closed", label: "Upheld — sponsor at fault, cancel the prize" },
  { key: "winner_claim_rejected", label: "Rejected — evidence shows it was delivered" },
] as const;

export function OpsQueue({ view, cases, businesses }: { view: "disputes" | "overdue" | "frozen"; cases: OpsCase[]; businesses: FrozenBiz[] }) {
  if (view === "frozen") {
    if (!businesses.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="No frozen sponsors" />;
    return <div className="mt-6 space-y-4">{businesses.map((b) => <FrozenRow key={b.id} b={b} />)}</div>;
  }
  if (!cases.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title="Queue is clear">{view === "disputes" ? "No open disputes." : "No overdue prizes."}</EmptyState>;
  return <div className="mt-6 space-y-4">{cases.map((c) => <CaseRow key={c.id} c={c} resolvable={view === "disputes"} />)}</div>;
}

function CaseRow({ c, resolvable }: { c: OpsCase; resolvable: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]["key"]>("redeliver");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function resolve() {
    setBusy(true);
    try {
      const r = await api<{ status: string }>(`/admin/fulfillment/${c.id}/resolve`, { method: "POST", body: { outcome, note } });
      toast("success", `Resolved — case is now ${r.status}`);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? (e.fieldErrors().note ?? e.message) : "Couldn't resolve"); } finally { setBusy(false); }
  }
  return (
    <Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {c.dispute ? <Badge tone="danger">Disputed</Badge> : <Badge tone="warning">Overdue since <LocalTime iso={c.overdueSince!} style="date" /></Badge>}
            <Badge>{METHOD_LABEL[c.method] ?? c.method}</Badge>
            {c.evidenceLevel && <Badge tone="info">Evidence: {c.evidenceLevel.replace(/_/g, " ")}</Badge>}
          </div>
          <h2 className="mt-3 font-display text-lg font-semibold text-ink-950">{c.competitionTitle}</h2>
          <p className="text-sm text-ink-500">
            Sponsor <Link href={`/b/${c.business.slug}`} className="font-medium text-ink-800 hover:underline">{c.business.name}</Link> · winner {c.winner.displayName} (@{c.winner.handle})
            {c.trackingNumber && <> · {c.carrier} {c.trackingNumber}</>}
          </p>
          {c.dispute && (
            <blockquote className="mt-3 rounded-xl bg-danger-50 p-3 text-sm text-ink-800 ring-1 ring-danger-500/20">
              <strong>{DISPUTE_REASONS[c.dispute.reason as keyof typeof DISPUTE_REASONS]}</strong> — &ldquo;{c.dispute.details}&rdquo;
              <span className="mt-1 block text-xs text-ink-500">Opened <LocalTime iso={c.dispute.openedAt} /></span>
            </blockquote>
          )}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-semibold text-ink-700">Case history & evidence ({c.events.length})</summary>
            <div className="mt-3"><Timeline events={c.events} tone="light" /></div>
          </details>
        </div>
        {resolvable ? (
          <div className="space-y-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
            <p className="text-sm font-semibold text-ink-900">Decision</p>
            <Select tone="light" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)} aria-label="Outcome">
              {OUTCOMES.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </Select>
            <Textarea tone="light" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reasoning (shared in the case history)" aria-label="Decision note" />
            <Button className="w-full" loading={busy} disabled={note.trim().length < 10} onClick={resolve}>Record decision</Button>
            <p className="text-xs text-ink-500">Upheld outcomes count against the sponsor&apos;s reliability; two in 90 days freeze new competitions.</p>
          </div>
        ) : (
          <p className="text-sm text-ink-500">The sponsor and winner have been notified. Two or more overdue prizes freeze the sponsor&apos;s new competitions automatically.</p>
        )}
      </div>
    </Panel>
  );
}

function FrozenRow({ b }: { b: FrozenBiz }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function unfreeze() {
    setBusy(true);
    try {
      await api(`/admin/businesses/${b.id}/unfreeze`, { method: "POST", body: { note } });
      toast("success", `${b.name} can create competitions again`);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't lift the freeze"); } finally { setBusy(false); }
  }
  return (
    <Panel>
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-display text-lg font-semibold text-ink-950"><Snowflake className="size-5 text-info-500" aria-hidden />{b.name}</p>
          <p className="mt-1 text-sm text-ink-600">{b.reason}</p>
          <p className="mt-1 text-xs text-ink-500">Frozen <LocalTime iso={b.frozenAt} /> · {b.metrics?.unresolvedOverdue ?? 0} overdue · {b.metrics?.openDisputes ?? 0} open disputes · {b.metrics?.disputesUpheld90d ?? 0} upheld (90d)</p>
        </div>
        <div className="w-full max-w-sm space-y-2">
          <Textarea tone="light" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why the freeze can be lifted (sent to the sponsor)" aria-label="Unfreeze note" />
          <Button size="sm" variant="outline-light" loading={busy} disabled={note.trim().length < 10} onClick={unfreeze}>Lift freeze</Button>
        </div>
      </div>
    </Panel>
  );
}
