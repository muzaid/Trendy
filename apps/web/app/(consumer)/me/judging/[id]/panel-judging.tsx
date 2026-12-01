"use client";

import { Gavel, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Checkbox, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ReviewEntry, ReviewList } from "@/lib/competition-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function PanelJudging({ competition, declaration, list }: {
  competition: { id: string; title: string; status: string };
  declaration: { hasConflict: boolean | null; entryIds: string[]; note: string };
  list: ReviewList;
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const declared = declaration.hasConflict !== null;
  const [editing, setEditing] = useState(!declared);
  const [conflicted, setConflicted] = useState<string[]>(declaration.entryIds);
  const [note, setNote] = useState(declaration.note);
  const [busy, setBusy] = useState<string | null>(null);
  const [scoring, setScoring] = useState<ReviewEntry | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});

  async function declare(hasConflict: boolean) {
    setBusy("declare");
    try {
      await api(`/competitions/${competition.id}/judging/conflicts`, { method: "PUT", body: { hasConflict, entryIds: hasConflict ? conflicted : [], note } });
      toast("success", tr("Declaration saved"));
      setEditing(false);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }
  async function saveScore() {
    setBusy("score");
    try {
      await api(`/entries/${scoring!.id}/score`, { method: "PUT", body: { scores } });
      toast("success", tr("Score saved"));
      setScoring(null);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <Link href="/me/judging" className="text-sm text-ink-400 hover:text-white"><Tr>{"← Judging"}</Tr></Link>
      <h1 className="mt-2 font-display text-3xl font-bold"><bdi>{competition.title}</bdi></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Score each accepted entry 0–10 on every criterion. Your scores are averaged with the other judges'."}</Tr></p>

      <section aria-labelledby="coi" className="mt-6 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="coi" className="flex items-center gap-2 font-display text-xl font-semibold"><ShieldCheck className="size-5 text-volt-400" aria-hidden /><Tr>{"Conflicts of interest"}</Tr></h2>
        {!editing ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-ink-300">
            <span><Tr>{declaration.hasConflict ? `You declared a conflict on ${declaration.entryIds.length} entr${declaration.entryIds.length === 1 ? "y" : "ies"}. You can't score ${declaration.entryIds.length === 1 ? "it" : "them"}.` : "You declared no conflicts."}</Tr></span>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Tr>{"Update"}</Tr></Button>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-ink-300"><Tr>{"Tick any entrant you know personally, work with, or have another interest in. You won't be able to score them."}</Tr></p>
            <div className="space-y-2">
              {list.data.map((e) => (
                <Checkbox key={e.id} checked={conflicted.includes(e.id)} onChange={(ev) => setConflicted(ev.target.checked ? [...conflicted, e.id] : conflicted.filter((x) => x !== e.id))} label={`${e.entrant.displayName} (@${e.entrant.handle})`} />
              ))}
            </div>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-label={tr("Explain your conflict (optional)")} placeholder={tr("Explain your conflict (optional)")} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={busy === "declare"} onClick={() => void declare(false)} disabled={conflicted.length > 0}><Tr>{"I have no conflicts"}</Tr></Button>
              <Button size="sm" loading={busy === "declare"} onClick={() => void declare(true)} disabled={conflicted.length === 0 && note.trim().length < 10}><Tr>{"Declare conflicts"}</Tr></Button>
            </div>
          </div>
        )}
      </section>

      {competition.status !== "judging" && <Alert kind="info" className="mt-6"><Tr>{"Scoring opens when the business starts judging"}</Tr><Tr>{competition.status === "active" ? " after entries close" : ""}</Tr>.</Alert>}

      <ul className="mt-6 space-y-3">
        {list.data.length === 0 && <EmptyState tone="dark" icon={<Gavel className="size-6" aria-hidden />} title={tr("No accepted entries yet")}><Tr>{"Accepted entries appear here."}</Tr></EmptyState>}
        {list.data.map((e) => (
          <li key={e.id} className="flex items-center gap-4 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
            <Link href={e.video ? `/v/${e.video.id}` : "#"} className="block h-24 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-800" aria-label={`Watch ${e.entrant.displayName}'s entry`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {e.video?.posterUrl && <img src={e.video.posterUrl} alt="" className="size-full object-cover" />}
            </Link>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-semibold"><Avatar name={e.entrant.displayName} src={e.entrant.avatarUrl} size={22} /><bdi>{e.entrant.displayName}</bdi></p>
              <p className="mt-1 line-clamp-2 text-sm text-ink-300"><Tr>{e.video?.caption ?? "Video unavailable"}</Tr></p>
            </div>
            {e.conflicted ? <Badge tone="neutral"><Tr>{"Conflict declared"}</Tr></Badge> : list.canScore && competition.status === "judging" ? (
              <Button size="sm" variant={e.myScore ? "secondary" : "primary"} onClick={() => { setScoring(e); setScores(e.myScore?.scores ?? Object.fromEntries(list.rubric.map((r) => [r.key, 5]))); }}><Tr>{e.myScore ? "Edit score" : "Score"}</Tr></Button>
            ) : e.myScore ? <Badge tone="success"><Tr>{"Scored"}</Tr></Badge> : null}
          </li>
        ))}
      </ul>

      <Dialog open={!!scoring} onClose={() => setScoring(null)} title={`Score ${scoring?.entrant.displayName ?? ""}`}>
        <div className="space-y-5 p-5">
          {list.rubric.map((r) => (
            <label key={r.key} className="block">
              <span className="flex justify-between text-sm font-medium"><span><Tr>{String(r.label ?? "")}</Tr> <span className="font-normal text-ink-400">· {r.weight}%</span></span><span className="font-semibold tabular-nums">{scores[r.key] ?? 0}/10</span></span>
              <input type="range" min={0} max={10} step={1} value={scores[r.key] ?? 0} onChange={(e) => setScores({ ...scores, [r.key]: Number(e.target.value) })} className="mt-2 w-full accent-volt-400" />
            </label>
          ))}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setScoring(null)}><Tr>{"Cancel"}</Tr></Button>
            <Button loading={busy === "score"} onClick={() => void saveScore()}><Tr>{"Save score"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
