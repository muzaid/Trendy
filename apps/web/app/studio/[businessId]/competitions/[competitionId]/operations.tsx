"use client";

import { formatMoney, JUDGING_LABELS, ordinal, RUBRIC_METHODS, tieRuleText, VOTE_METHODS, type CompetitionStatus } from "@vybe/domain";
import clsx from "clsx";
import { Ban, CheckCircle2, ExternalLink, Flag, Gavel, Heart, Ruler, Trophy, Vote, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { STATUS_LABEL, type ManageData, type Results, type ReviewEntry } from "@/lib/competition-types";
import { compact } from "@/lib/format";
import { LocalTime } from "@/components/ui/local-time";
import { ParticipantLimitEditor } from "@/components/competition/participant-limit-editor";
import { CompetitionStats } from "./competition-stats";
import { DisqualifyDialog, ExpertPanel, VerifyDialog, VotePanel } from "./format-panels";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const TIMELINE: CompetitionStatus[] = ["review_pending", "scheduled", "active", "submission_closed", "judging", "finalized"];

export function Operations({ data }: { data: ManageData }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const c = data.competition;
  const d = data.draft;
  const [entries, setEntries] = useState<ReviewEntry[] | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "accepted" | "rejected">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ReviewEntry | null>(null);
  const [reason, setReason] = useState("");
  const [scoring, setScoring] = useState<ReviewEntry | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [awardPicks, setAwardPicks] = useState<Record<string, string>>({});
  const [disqualifying, setDisqualifying] = useState<ReviewEntry | null>(null);
  const [verifying, setVerifying] = useState<ReviewEntry | null>(null);
  const method = d.judgingMethod;
  const rubricJudged = RUBRIC_METHODS.includes(method);
  const voteJudged = VOTE_METHODS.includes(method);

  async function loadEntries() {
    try {
      const r = await api<{ data: ReviewEntry[] }>(`/competitions/${c.id}/review-entries?status=${filter}`);
      setEntries(r.data);
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't load entries");
      setEntries([]);
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setEntries(null); void loadEntries(); }, [filter, c.status]);
  useEffect(() => {
    if (c.status === "finalized") void api<Results>(`/competitions/${c.id}/results`).then(setResults).catch(() => {});
  }, [c.id, c.status]);

  async function act(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast("success", ok);
      router.refresh();
      await loadEntries();
      return true;
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const awards = d.prizes.filter((p) => p.kind === "award");
  const canReview = data.permissions.canManage && ["active", "submission_closed", "judging"].includes(c.status);
  const stepIndex = TIMELINE.indexOf(c.status);

  return (
    <div className="space-y-6">
      {c.status === "review_pending" && (
        <Alert kind="info" title={tr("Waiting for VYBE review")}><Tr>{"We're checking the evidence for your higher-value prizes. You'll be able to make changes again if you withdraw it from review."}</Tr>{data.permissions.canManage && <Button size="sm" variant="outline-light" className="ms-3" loading={busy === "withdraw"} onClick={() => act("withdraw", () => api(`/competitions/${c.id}/withdraw-review`, { method: "POST" }), "Back to draft")}><Tr>{"Withdraw from review"}</Tr></Button>}
        </Alert>
      )}
      {c.status === "cancelled" && <Alert kind="danger" title={tr("Cancelled")}>{c.cancelReason}</Alert>}

      {/* status timeline */}
      {c.status !== "cancelled" && (
        <Panel>
          <ol className="flex flex-wrap items-center gap-2" aria-label={tr("Competition progress")}>
            {TIMELINE.map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                <span className={clsx("rounded-full px-3 py-1 text-xs font-semibold", i < stepIndex ? "bg-success-50 text-success-500" : i === stepIndex ? "bg-ink-900 text-white" : "bg-ink-50 text-ink-400")} aria-current={i === stepIndex ? "step" : undefined}>
                  <Tr>{String(STATUS_LABEL[s] ?? "")}</Tr>
                </span>
                {i < TIMELINE.length - 1 && <span className="h-px w-4 bg-ink-200" aria-hidden />}
              </li>
            ))}
          </ol>
          <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-4">
            <div><dt className="text-ink-500"><Tr>{"Opens"}</Tr></dt><dd className="font-semibold">{d.startAt ? <LocalTime iso={d.startAt} /> : "—"}</dd></div>
            <div><dt className="text-ink-500"><Tr>{"Closes"}</Tr></dt><dd className="font-semibold">{d.endAt ? <LocalTime iso={d.endAt} /> : "—"}</dd></div>
            <div><dt className="text-ink-500"><Tr>{"Entries"}</Tr></dt><dd className="font-semibold">{data.entries?.total ?? 0} <span className="font-normal text-ink-500">({data.entries?.accepted ?? 0}{" "}<Tr>{"accepted,"}</Tr>{" "}{data.entries?.pending ?? 0}{" "}<Tr>{"to review)"}</Tr></span></dd></div>
            <div><dt className="text-ink-500"><Tr>{"Committed liability"}</Tr></dt><dd className="font-semibold">{formatMoney(c.liabilityMinor, d.currency)} <span className="font-normal text-ink-500"><Tr>{"· rules v"}</Tr>{c.rulesVersion}</span></dd></div>
          </dl>
          {(d.entryRules.maxParticipants !== null || ["review_pending", "scheduled", "active"].includes(c.status)) && (
            <div className="mt-4 text-sm">
              <p className="mb-1 text-ink-500"><Tr>{"Participants"}</Tr></p>
              <ParticipantLimitEditor competitionId={c.id} limit={d.entryRules.maxParticipants} participants={data.participants}
                canEdit={data.permissions.canManage && ["review_pending", "scheduled", "active"].includes(c.status)} />
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-2 border-t border-ink-100 pt-5">
            <ButtonLink href={`/c/${c.id}`} size="sm" variant="outline-light" icon={<ExternalLink className="size-4" aria-hidden />}><Tr>{"Public page"}</Tr></ButtonLink>
            {data.permissions.canManage && c.status === "submission_closed" && (
              <Button size="sm" loading={busy === "judge"} icon={<Gavel className="size-4" aria-hidden />} onClick={() => act("judge", () => api(`/competitions/${c.id}/start-judging`, { method: "POST" }), "Judging has started")}><Tr>{"Start judging"}</Tr></Button>
            )}
            {data.permissions.canManage && c.status === "judging" && (
              <Button size="sm" icon={<Trophy className="size-4" aria-hidden />} onClick={() => setFinalizeOpen(true)}><Tr>{"Finalise results"}</Tr></Button>
            )}
            {data.permissions.canManage && !["finalized", "archived", "cancelled"].includes(c.status) && (
              <Button size="sm" variant="ghost" className="text-danger-500" icon={<Ban className="size-4" aria-hidden />} onClick={() => setCancelOpen(true)}><Tr>{"Cancel competition"}</Tr></Button>
            )}
          </div>
          {c.status === "active" && <p className="mt-3 text-xs text-ink-500"><Tr>{"Entries close automatically at the end time. Rules are locked while the competition runs."}</Tr></p>}
          {c.status !== "finalized" && <p className="mt-3 text-xs text-ink-500"><span className="font-semibold">{JUDGING_LABELS[method].title}.</span> {JUDGING_LABELS[method].help}{" "}<Tr>{"Ties:"}</Tr>{" "}{tieRuleText(method)}</p>}
          {c.status === "judging" && rubricJudged && <p className="mt-1 text-xs text-ink-500"><Tr>{"Score every accepted entry, then finalise. Results are computed on the server from the published rules."}</Tr></p>}
          {c.status === "judging" && method === "objective" && <p className="mt-1 text-xs text-ink-500"><Tr>{"Verify or reject every accepted entry's claimed result, then finalise."}</Tr></p>}
          {c.status === "judging" && d.judgingMethod === "engagement" && <p className="mt-3 text-xs text-ink-500"><Tr>{"Ranking uses each entry's"}</Tr>{" "}{d.engagementMetric}{" "}<Tr>{"frozen when entries closed."}</Tr></p>}
        </Panel>
      )}

      {/* results */}
      {results?.finalized && (
        <Panel title={tr("Results")} action={<span className="text-xs text-ink-500"><Tr>{"Finalised"}</Tr>{" "}{results.finalizedAt ? <LocalTime iso={results.finalizedAt} style="relative" /> : ""} · {results.method}{" "}<Tr>{"· rules v"}</Tr>{results.rulesVersion}</span>}>
          <ul className="divide-y divide-ink-100">
            {results.winners.map((w) => (
              <li key={w.prize.id} className="flex items-center gap-3 py-3 first:pt-0">
                <span className="grid size-10 place-items-center rounded-xl bg-gold-400 font-display text-xs font-extrabold text-ink-950">{w.rank ? ordinal(w.rank) : "★"}</span>
                <div className="flex-1"><p className="font-semibold">{w.prize.title}</p><p className="text-sm text-ink-500"><Tr>{w.winner ? `${w.winner.displayName} (@${w.winner.handle})` : "Winner (chose not to be named publicly)"}</Tr>{w.score ? ` · score ${w.score}` : ""}</p></div>
                <Badge tone="gold"><Tr>{"Awarded"}</Tr></Badge>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-ink-600">{results.participantRewards.toLocaleString("en")}{" "}<Tr>{"participant reward"}</Tr>{results.participantRewards === 1 ? "" : "s"}{" "}<Tr>{"issued"}</Tr>{results.rewardCap ? ` (cap ${results.rewardCap.toLocaleString("en")})` : ""}<Tr>{". Winners claim and track delivery from their rewards page; manage delivery in"}</Tr>{" "}<a href="../fulfillment" className="font-semibold underline"><Tr>{"Prize fulfillment"}</Tr></a>.</p>
        </Panel>
      )}

      {!["draft", "review_pending", "scheduled"].includes(c.status) && <CompetitionStats competitionId={c.id} title={d.title} />}

      {/* entries */}
      {!["draft", "review_pending", "scheduled"].includes(c.status) && (
        <Panel title={tr("Entries")} action={
          <div className="flex gap-1" role="tablist" aria-label={tr("Filter entries")}>
            {(["all", "pending", "accepted", "rejected"] as const).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={clsx("rounded-full px-3 py-1 text-xs font-semibold capitalize", filter === f ? "bg-ink-900 text-white" : "text-ink-500 hover:bg-ink-50")}>{f}</button>
            ))}
          </div>
        }>
          {entries === null ? <div className="grid place-items-center py-10"><Spinner className="size-6 text-ink-400" /></div> : entries.length === 0 ? (
            <EmptyState icon={<Trophy className="size-6" aria-hidden />} title={tr("No entries here yet")}><Tr>{"Entries appear as soon as people submit them."}</Tr></EmptyState>
          ) : (
            <ul className="divide-y divide-ink-100">
              {entries.map((e) => (
                <li key={e.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                  <Link href={e.video ? `/v/${e.video.id}` : "#"} className="block h-24 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-100" aria-label={tr("Watch entry")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {e.video?.posterUrl && <img src={e.video.posterUrl} alt="" className="size-full object-cover" />}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-semibold text-ink-900"><Avatar name={e.entrant.displayName} src={e.entrant.avatarUrl} size={22} />{e.entrant.displayName} <span className="font-normal text-ink-500">@{e.entrant.handle}</span></p>
                    <p className="mt-1 line-clamp-2 text-sm text-ink-600"><Tr>{e.video?.caption ?? "Video unavailable"}</Tr></p>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-500">
                      <span><Tr>{"Submitted"}</Tr>{" "}<LocalTime iso={e.submittedAt} style="relative" /></span>
                      {e.metricSnapshot && <span className="flex items-center gap-1"><Heart className="size-3" aria-hidden />{compact(e.metricSnapshot.likes)}{" "}<Tr>{"likes at close"}</Tr></span>}
                      {rubricJudged && e.status === "accepted" && <span>{e.judgeCount}{" "}<Tr>{"judge score"}</Tr>{e.judgeCount === 1 ? "" : "s"}<Tr>{e.myScore ? " (incl. yours)" : ""}</Tr></span>}
                      {voteJudged && e.votes !== null && <span className="flex items-center gap-1"><Vote className="size-3" aria-hidden />{e.votes}{" "}<Tr>{"vote"}</Tr>{e.votes === 1 ? "" : "s"}</span>}
                      {e.objective && <span className="flex items-center gap-1"><Ruler className="size-3" aria-hidden /><Tr>{"Claimed"}</Tr>{" "}{e.objective.claimedValue} {d.judgingConfig.objective.unit} · <Tr>{e.objective.status === "verified" ? `verified ${e.objective.verifiedValue}` : e.objective.status === "rejected" ? "evidence rejected" : "to verify"}</Tr></span>}
                      {e.disqualification ? <span className="text-danger-500"><Tr>{"Disqualified ("}</Tr>{e.disqualification.rule})<Tr>{e.disqualification.appealed ? (e.disqualification.decision ? ` · appeal ${e.disqualification.decision}` : " · appeal with VYBE") : ""}</Tr></span>
                        : e.rejectionReason && <span className="text-danger-500"><Tr>{"Rejected:"}</Tr>{" "}{e.rejectionReason}</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Badge tone={e.status === "accepted" ? "success" : e.status === "rejected" ? "danger" : "warning"}><Tr>{e.status === "submitted" || e.status === "under_review" ? "To review" : e.status}</Tr></Badge>
                    {canReview && e.status !== "accepted" && <Button size="sm" variant="outline-light" loading={busy === `a${e.id}`} icon={<CheckCircle2 className="size-3.5" aria-hidden />} onClick={() => act(`a${e.id}`, () => api(`/entries/${e.id}/review`, { method: "POST", body: { decision: "accept" } }), "Entry accepted")}><Tr>{"Accept"}</Tr></Button>}
                    {canReview && e.status !== "rejected" && <Button size="sm" variant="ghost" className="text-ink-600" icon={<XCircle className="size-3.5" aria-hidden />} onClick={() => { setRejecting(e); setReason(""); }}><Tr>{"Reject"}</Tr></Button>}
                    {canReview && method === "objective" && e.status === "accepted" && e.objective && data.permissions.canJudge && (
                      <Button size="sm" variant={e.objective.status === "pending" ? "primary" : "outline-light"} icon={<Ruler className="size-3.5" aria-hidden />} onClick={() => setVerifying(e)}><Tr>{e.objective.status === "pending" ? "Verify result" : "Change"}</Tr></Button>
                    )}
                    {canReview && !e.disqualification && ["submitted", "under_review", "accepted"].includes(e.status) && (
                      <Button size="sm" variant="ghost" className="text-danger-500" icon={<Flag className="size-3.5" aria-hidden />} onClick={() => setDisqualifying(e)}><Tr>{"Disqualify"}</Tr></Button>
                    )}
                    {c.status === "judging" && rubricJudged && e.status === "accepted" && data.permissions.canJudge && !d.judgingConfig.panelOnly && (
                      <Button size="sm" variant={e.myScore ? "outline-light" : "primary"} icon={<Gavel className="size-3.5" aria-hidden />} onClick={() => { setScoring(e); setScores(e.myScore?.scores ?? Object.fromEntries(d.rubric.map((r) => [r.key, 5]))); setComment(e.myScore?.comment ?? ""); }}><Tr>{e.myScore ? "Edit score" : "Score"}</Tr></Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {voteJudged && !["draft", "review_pending", "scheduled"].includes(c.status) && <VotePanel competitionId={c.id} entries={entries} />}
      {rubricJudged && !["draft", "review_pending", "cancelled"].includes(c.status) && <ExpertPanel competitionId={c.id} canManage={data.permissions.canManage} closed={["finalized", "archived"].includes(c.status)} />}
      <DisqualifyDialog entry={disqualifying} onClose={() => { setDisqualifying(null); void loadEntries(); }} />
      <VerifyDialog entry={verifying} unit={d.judgingConfig.objective.unit} onClose={() => setVerifying(null)} onDone={() => void loadEntries()} />

      <Dialog open={!!rejecting} onClose={() => setRejecting(null)} title={tr("Reject entry")} tone="light">
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-600"><Tr>{"The entrant sees this reason. Be specific about which rule wasn't met."}</Tr></p>
          <Textarea tone="light" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label={tr("Reason")} placeholder={tr("The video doesn't feature za'atar, which the brief requires.")} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="text-ink-600" onClick={() => setRejecting(null)}><Tr>{"Cancel"}</Tr></Button>
            <Button variant="danger" disabled={reason.trim().length < 5} loading={busy === "reject"} onClick={async () => { if (await act("reject", () => api(`/entries/${rejecting!.id}/review`, { method: "POST", body: { decision: "reject", reason } }), "Entry rejected")) setRejecting(null); }}><Tr>{"Reject entry"}</Tr></Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!scoring} onClose={() => setScoring(null)} title={`Score ${scoring?.entrant.displayName ?? ""}`} tone="light">
        <div className="space-y-5 p-5">
          {d.rubric.map((r) => (
            <label key={r.key} className="block">
              <span className="flex justify-between text-sm font-medium text-ink-800"><span><Tr>{String(r.label ?? "")}</Tr> <span className="font-normal text-ink-400">· {r.weight}%</span></span><span className="font-semibold tabular-nums">{scores[r.key] ?? 0}/10</span></span>
              <input type="range" min={0} max={10} step={1} value={scores[r.key] ?? 0} onChange={(e) => setScores({ ...scores, [r.key]: Number(e.target.value) })} className="mt-2 w-full accent-ink-900" />
            </label>
          ))}
          <Textarea tone="light" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} aria-label={tr("Private judging note")} placeholder={tr("Private note for your team (optional)")} className="min-h-20" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="text-ink-600" onClick={() => setScoring(null)}><Tr>{"Cancel"}</Tr></Button>
            <Button loading={busy === "score"} onClick={async () => { if (await act("score", () => api(`/entries/${scoring!.id}/score`, { method: "PUT", body: { scores, comment: comment || undefined } }), "Score saved")) setScoring(null); }}><Tr>{"Save score"}</Tr></Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={finalizeOpen} onClose={() => setFinalizeOpen(false)} title={tr("Finalise results")} tone="light">
        <div className="space-y-4 p-5 text-sm text-ink-700">
          <p><Tr>{"VYBE re-checks every accepted entrant's eligibility, ranks entries"}</Tr>{" "}{({ jury_rubric: "by their averaged rubric score", engagement: `by ${d.engagementMetric} at close`, random_draw: "with an auditable random draw", public_vote: "by valid public votes", hybrid: `by ${d.judgingConfig.weights.jury}% jury score and ${d.judgingConfig.weights.votes}% votes`, objective: "by verified results" } as const)[method]}<Tr>{", awards places, and issues participant rewards up to the cap. This can't be undone."}</Tr></p>
          {awards.length > 0 && entries && (
            <div className="space-y-3">
              <p className="font-semibold text-ink-900"><Tr>{"Special awards"}</Tr></p>
              {awards.map((a) => {
                const prizeId = a.id ?? "";
                return (
                  <label key={prizeId} className="block">
                    <span className="text-xs text-ink-500">{a.awardName}: <Tr>{String(a.title ?? "")}</Tr></span>
                    <select className="mt-1 h-10 w-full rounded-xl px-3 ring-1 ring-ink-200" value={awardPicks[prizeId] ?? ""} onChange={(e) => setAwardPicks({ ...awardPicks, [prizeId]: e.target.value })}>
                      <option value="">{tr("Not awarded")}</option>
                      {entries.filter((e) => e.status === "accepted").map((e) => <option key={e.id} value={e.id}>{e.entrant.displayName}</option>)}
                    </select>
                  </label>
                );
              })}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="text-ink-600" onClick={() => setFinalizeOpen(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button loading={busy === "finalize"} onClick={async () => {
              const picks = Object.entries(awardPicks).filter(([, v]) => v).map(([prizeId, entryId]) => ({ prizeId, entryId }));
              if (await act("finalize", () => api(`/competitions/${c.id}/finalize`, { method: "POST", body: { awards: picks } }), "Results finalised")) setFinalizeOpen(false);
            }}><Tr>{"Finalise"}</Tr></Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={tr("Cancel competition")} tone="light">
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-600"><Tr>{"Entrants will see your reason. Cancelling a competition that already has entries may affect your business's trust record."}</Tr></p>
          <Textarea tone="light" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={500} aria-label={tr("Reason for cancelling")} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="text-ink-600" onClick={() => setCancelOpen(false)}><Tr>{"Keep it running"}</Tr></Button>
            <Button variant="danger" disabled={cancelReason.trim().length < 10} loading={busy === "cancel"} onClick={async () => { if (await act("cancel", () => api(`/competitions/${c.id}/cancel`, { method: "POST", body: { reason: cancelReason } }), "Competition cancelled")) setCancelOpen(false); }}><Tr>{"Cancel competition"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
