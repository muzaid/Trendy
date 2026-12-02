"use client";

import { Flag, Gavel, ShieldAlert, Trash2, UserPlus, Vote } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ReviewEntry } from "@/lib/competition-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface Judge { userId: string; handle: string; displayName: string; avatarUrl: string | null; status: string; conflicts: { hasConflict: boolean | null; entries: number; note: string | null } | null }

/** Invited expert judges: invite by handle, see acceptance and conflict declarations, remove. */
export function ExpertPanel({ competitionId, canManage, closed }: { competitionId: string; canManage: boolean; closed: boolean }) {
  const tr = useTr();
  const toast = useToast();
  const [data, setData] = useState<{ panelOnly: boolean; data: Judge[] } | null>(null);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api<{ panelOnly: boolean; data: Judge[] }>(`/competitions/${competitionId}/judges`).then(setData).catch(() => setData({ panelOnly: false, data: [] }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [competitionId]);

  async function invite() {
    setBusy(true);
    try {
      await api(`/competitions/${competitionId}/judges`, { method: "POST", body: { handle } });
      toast("success", tr("Invitation sent"));
      setHandle("");
      await load();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't invite");
    } finally { setBusy(false); }
  }
  async function remove(j: Judge) {
    if (!confirm(`Remove ${j.displayName} from the panel? Their scores will no longer count.`)) return;
    try {
      await api(`/competitions/${competitionId}/judges/${j.userId}`, { method: "DELETE" });
      await load();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't remove"); }
  }

  return (
    <Panel title={tr("Expert panel")} action={data?.panelOnly ? <Badge tone="info"><Tr>{"Panel-only scoring"}</Tr></Badge> : undefined}>
      <p className="mb-4 text-sm text-ink-600"><Tr>{"Invite outside experts by their VYBE handle. They declare conflicts of interest before scoring and can't score entries they're conflicted on. Entrants can't judge."}</Tr></p>
      {canManage && !closed && (
        <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void invite(); }}>
          <Input tone="light" aria-label={tr("Judge's handle")} placeholder="@handle" value={handle} onChange={(e) => setHandle(e.target.value)} className="flex-1" />
          <Button type="submit" size="sm" loading={busy} disabled={handle.trim().length < 2} icon={<UserPlus className="size-4" aria-hidden />}><Tr>{"Invite judge"}</Tr></Button>
        </form>
      )}
      {!data ? <Spinner className="size-5 text-ink-400" /> : data.data.length === 0 ? <p className="text-sm text-ink-500"><Tr>{"No expert judges invited."}</Tr></p> : (
        <ul className="divide-y divide-ink-100">
          {data.data.map((j) => (
            <li key={j.userId} className="flex items-center gap-3 py-3">
              <Avatar name={j.displayName} src={j.avatarUrl} size={32} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink-900">{j.displayName} <span className="font-normal text-ink-500">@{j.handle}</span></p>
                <p className="text-xs text-ink-500"><Tr>{j.conflicts ? (j.conflicts.hasConflict ? `Declared a conflict on ${j.conflicts.entries} entr${j.conflicts.entries === 1 ? "y" : "ies"}${j.conflicts.note ? `: ${j.conflicts.note}` : ""}` : "Declared no conflicts") : j.status === "active" ? "Hasn't declared conflicts yet (can't score until they do)" : ""}</Tr></p>
              </div>
              <Badge tone={j.status === "active" ? "success" : j.status === "invited" ? "warning" : "neutral"}><Tr>{j.status === "invited" ? "Invited" : j.status === "active" ? "On panel" : j.status}</Tr></Badge>
              {canManage && !closed && ["invited", "active"].includes(j.status) && (
                <button onClick={() => void remove(j)} className="grid size-9 place-items-center rounded-full text-ink-500 hover:bg-ink-50 hover:text-danger-500" aria-label={`Remove ${j.displayName}`}><Trash2 className="size-4" /></button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

interface VoteSummary { entries: { entryId: string; votes: number; voided: number; flags: string[] }[]; flagged: number; review: { at: string; note: string | null } | null }

/** Vote totals for the sponsor, with integrity flags and VYBE's review status. */
export function VotePanel({ competitionId, entries }: { competitionId: string; entries: ReviewEntry[] | null }) {
  const tr = useTr();
  const [s, setS] = useState<VoteSummary | null>(null);
  useEffect(() => { void api<VoteSummary>(`/competitions/${competitionId}/votes/summary`).then(setS).catch(() => setS(null)); }, [competitionId, entries]);
  if (!s) return null;
  const name = (id: string) => entries?.find((e) => e.id === id)?.entrant.displayName ?? "Entry";
  return (
    <Panel title={tr("Public voting")} action={s.flagged ? <Badge tone="warning">{s.flagged}{" "}<Tr>{"flagged"}</Tr></Badge> : <Badge tone="success"><Tr>{"No flags"}</Tr></Badge>}>
      {s.flagged > 0 && (
        <Alert kind={s.review ? "success" : "warning"} title={tr(s.review ? "Reviewed by VYBE" : "Waiting for VYBE review")} className="mb-4">
          <Tr>{s.review ? s.review.note : "Some voting looks coordinated. VYBE staff will review it after voting closes; results can be finalised once they have."}</Tr>
        </Alert>
      )}
      {s.entries.length === 0 ? <EmptyState icon={<Vote className="size-6" aria-hidden />} title={tr("No votes yet")}><Tr>{"Votes appear here as they come in. Entrants and the public don't see counts until results."}</Tr></EmptyState> : (
        <ul className="divide-y divide-ink-100 text-sm">
          {[...s.entries].sort((a, b) => b.votes - a.votes).map((e) => (
            <li key={e.entryId} className="flex items-center gap-3 py-2">
              <span className="flex-1 font-medium text-ink-900">{name(e.entryId)}</span>
              {e.flags.length > 0 && <span className="flex items-center gap-1 text-xs text-warning-500"><ShieldAlert className="size-3.5" aria-hidden />{e.flags.join("; ")}</span>}
              {e.voided > 0 && <span className="text-xs text-ink-500">{e.voided}{" "}<Tr>{"voided"}</Tr></span>}
              <span className="w-16 text-end font-semibold tabular-nums">{e.votes}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Disqualify an entry, citing the rule and explaining why (the entrant can appeal to VYBE). */
export function DisqualifyDialog({ entry, onClose }: { entry: ReviewEntry | null; onClose: () => void }) {
  const tr = useTr();
  const toast = useToast();
  const router = useRouter();
  const [rule, setRule] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setRule(""); setReason(""); }, [entry]);
  async function submit() {
    setBusy(true);
    try {
      await api(`/entries/${entry!.id}/disqualify`, { method: "POST", body: { rule, reason } });
      toast("success", tr("Entry disqualified. The entrant has been told and can appeal."));
      router.refresh();
      onClose();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't disqualify"); } finally { setBusy(false); }
  }
  return (
    <Dialog open={!!entry} onClose={onClose} title={`Disqualify ${entry?.entrant.displayName ?? ""}`} tone="light">
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-600"><Tr>{"Name the rule that was broken and explain what you found. The entrant sees both and can appeal within 7 days; VYBE (not your team) reviews appeals, and results wait for the decision."}</Tr></p>
        <Field tone="light" label={tr("Rule broken")}>{(p) => <Input tone="light" {...p} value={rule} maxLength={120} placeholder={tr("One continuous take")} onChange={(e) => setRule(e.target.value)} />}</Field>
        <Field tone="light" label={tr("What you found")} hint={tr("At least 20 characters")}>{(p) => <Textarea tone="light" {...p} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="text-ink-600" onClick={onClose}><Tr>{"Cancel"}</Tr></Button>
          <Button variant="danger" icon={<Flag className="size-4" aria-hidden />} disabled={rule.trim().length < 3 || reason.trim().length < 20} loading={busy} onClick={() => void submit()}><Tr>{"Disqualify"}</Tr></Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Verify (or reject) an objective challenge result. */
export function VerifyDialog({ entry, unit, onClose, onDone }: { entry: ReviewEntry | null; unit: string; onClose: () => void; onDone: () => void }) {
  const tr = useTr();
  const toast = useToast();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"verify" | "reject" | null>(null);
  useEffect(() => { setValue(entry?.objective?.claimedValue ?? ""); setNote(""); }, [entry]);
  async function submit(decision: "verify" | "reject") {
    setBusy(decision);
    try {
      await api(`/entries/${entry!.id}/objective`, { method: "PUT", body: decision === "verify" ? { decision, value: Number(value), note } : { decision, note } });
      toast("success", decision === "verify" ? "Result verified" : "Evidence rejected");
      onDone();
      onClose();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }
  return (
    <Dialog open={!!entry} onClose={onClose} title={`Verify ${entry?.entrant.displayName ?? ""}'s result`} tone="light">
      <div className="space-y-4 p-5 text-sm">
        <div className="rounded-xl bg-ink-50 p-3">
          <p><span className="text-ink-500"><Tr>{"Claimed:"}</Tr></span> <span className="font-semibold">{entry?.objective?.claimedValue} {unit}</span></p>
          <p className="mt-1 text-ink-700"><span className="text-ink-500"><Tr>{"Evidence:"}</Tr></span> {entry?.objective?.evidenceNote}</p>
        </div>
        <p className="text-ink-600"><Tr>{"Watch the entry, then enter the value you can confirm from the evidence (it may differ from the claim), or reject the evidence with a reason."}</Tr></p>
        <Field tone="light" label={`Verified value${unit ? ` (${unit})` : ""}`}>{(p) => <Input tone="light" {...p} type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
        <Field tone="light" label={tr("Note")} hint={tr("Required when rejecting (the entrant sees it)")}>{(p) => <Textarea tone="light" {...p} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="text-danger-500" disabled={note.trim().length < 10} loading={busy === "reject"} onClick={() => void submit("reject")}><Tr>{"Reject evidence"}</Tr></Button>
          <Button icon={<Gavel className="size-4" aria-hidden />} disabled={value === "" || Number.isNaN(Number(value))} loading={busy === "verify"} onClick={() => void submit("verify")}><Tr>{"Verify"}</Tr></Button>
        </div>
      </div>
    </Dialog>
  );
}
