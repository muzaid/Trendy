"use client";

import { Scale, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface VoteReviewItem { id: string; title: string; status: string; flagged: number; votes: number }
export interface AppealItem { id: string; competition: { id: string; title: string }; entrant: string; rule: string; reason: string; statement: string | null; appealedAt: string; caseId: string | null }
interface Summary { entries: { entryId: string; votes: number; voided: number; flags: string[] }[] }

function VoteReview({ item }: { item: VoteReviewItem }) {
  const router = useRouter();
  const toast = useToast();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function open() {
    setLoading(true);
    try { setSummary(await api<Summary>(`/competitions/${item.id}/votes/summary`)); } finally { setLoading(false); }
  }
  async function voidVotes(entryId: string, scope: "new_accounts" | "all") {
    const reason = prompt("Reason for voiding (recorded and audited):");
    if (!reason || reason.trim().length < 10) { if (reason !== null) toast("error", "Give a reason of at least 10 characters"); return; }
    setBusy(entryId + scope);
    try {
      const r = await api<{ voided: number }>(`/competitions/${item.id}/votes/void`, { method: "POST", body: { entryId, scope, reason } });
      toast("success", `${r.voided} vote${r.voided === 1 ? "" : "s"} voided`);
      await open();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't void"); } finally { setBusy(null); }
  }
  async function markReviewed() {
    setBusy("review");
    try {
      await api(`/competitions/${item.id}/votes/review`, { method: "POST", body: { note } });
      toast("success", "Marked as reviewed — the sponsor can finalise results");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }
  return (
    <li className="rounded-2xl bg-white p-5 ring-1 ring-ink-200">
      <div className="flex flex-wrap items-center gap-3">
        <ShieldAlert className="size-5 text-warning-500" aria-hidden />
        <Link href={`/c/${item.id}`} className="flex-1 font-semibold text-ink-950 hover:underline">{item.title}</Link>
        <span className="text-sm text-ink-600">{item.flagged} flagged entr{item.flagged === 1 ? "y" : "ies"} · {item.votes} valid votes</span>
        {!summary && <Button size="sm" variant="outline-light" loading={loading} onClick={() => void open()}>Review votes</Button>}
      </div>
      {loading && !summary && <Spinner className="mt-3 size-5 text-ink-400" />}
      {summary && (
        <div className="mt-4 space-y-4">
          <ul className="divide-y divide-ink-100 text-sm">
            {summary.entries.map((e) => (
              <li key={e.entryId} className="flex flex-wrap items-center gap-3 py-2">
                <span className="font-mono text-xs text-ink-500">{e.entryId.slice(0, 8)}</span>
                <span className="flex-1 text-ink-800">{e.votes} valid{e.voided ? ` · ${e.voided} voided` : ""}{e.flags.length ? ` — ${e.flags.join("; ")}` : ""}</span>
                {e.flags.length > 0 && <>
                  <Button size="sm" variant="outline-light" loading={busy === e.entryId + "new_accounts"} onClick={() => void voidVotes(e.entryId, "new_accounts")}>Void new-account votes</Button>
                  <Button size="sm" variant="ghost" className="text-danger-500" loading={busy === e.entryId + "all"} onClick={() => void voidVotes(e.entryId, "all")}>Void all</Button>
                </>}
              </li>
            ))}
          </ul>
          <Textarea tone="light" aria-label="Review summary" placeholder="What you checked and decided (kept with the results)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          <Button size="sm" disabled={note.trim().length < 10} loading={busy === "review"} onClick={() => void markReviewed()}>Mark voting reviewed</Button>
        </div>
      )}
    </li>
  );
}

function Appeal({ item }: { item: AppealItem }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(decision: "upheld" | "reinstated") {
    setBusy(decision);
    try {
      await api(`/disqualifications/${item.id}/decide`, { method: "POST", body: { decision, note } });
      toast("success", decision === "reinstated" ? "Entry reinstated" : "Disqualification upheld");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }
  return (
    <li className="rounded-2xl bg-white p-5 ring-1 ring-ink-200">
      <p className="flex flex-wrap items-center gap-2 text-sm text-ink-600"><Scale className="size-4 text-ink-500" aria-hidden />
        <Link href={`/c/${item.competition.id}`} className="font-semibold text-ink-950 hover:underline">{item.competition.title}</Link> · @{item.entrant} · appealed <LocalTime iso={item.appealedAt} style="relative" />
        {item.caseId && <> · <Link href={`/admin/support/${item.caseId}`} className="underline">Support case</Link></>}
      </p>
      <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs font-semibold text-ink-500 uppercase">Business: {item.rule}</dt><dd className="mt-1 text-ink-800">{item.reason}</dd></div>
        <div className="rounded-xl bg-ink-50 p-3"><dt className="text-xs font-semibold text-ink-500 uppercase">Entrant&apos;s appeal</dt><dd className="mt-1 text-ink-800">{item.statement}</dd></div>
      </dl>
      <Textarea tone="light" className="mt-3" aria-label="Decision note" placeholder="Explain the decision (both sides see this)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={note.trim().length < 10} loading={busy === "reinstated"} onClick={() => void decide("reinstated")}>Reinstate entry</Button>
        <Button size="sm" variant="outline-light" disabled={note.trim().length < 10} loading={busy === "upheld"} onClick={() => void decide("upheld")}>Uphold disqualification</Button>
      </div>
    </li>
  );
}

export function ReviewQueues({ votes, appeals }: { votes: VoteReviewItem[]; appeals: AppealItem[] }) {
  return (
    <div className="mt-8 grid gap-10">
      <section aria-labelledby="votes">
        <h2 id="votes" className="mb-3 font-display text-xl font-bold text-ink-950">Flagged voting ({votes.length})</h2>
        {votes.length === 0 ? <EmptyState icon={<ShieldAlert className="size-6" aria-hidden />} title="Nothing flagged">Closed vote-based competitions with suspicious voting appear here.</EmptyState>
          : <ul className="space-y-3">{votes.map((v) => <VoteReview key={v.id} item={v} />)}</ul>}
      </section>
      <section aria-labelledby="appeals">
        <h2 id="appeals" className="mb-3 font-display text-xl font-bold text-ink-950">Disqualification appeals ({appeals.length})</h2>
        {appeals.length === 0 ? <EmptyState icon={<Scale className="size-6" aria-hidden />} title="No open appeals">Entrants&apos; appeals appear here.</EmptyState>
          : <ul className="space-y-3">{appeals.map((a) => <Appeal key={a.id} item={a} />)}</ul>}
      </section>
    </div>
  );
}
