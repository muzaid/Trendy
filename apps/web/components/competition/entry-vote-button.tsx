"use client";

import { Check, Vote } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useAuthGate } from "@/components/video/auth-gate";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface VoteState { voting: boolean; open?: boolean; signedIn?: boolean; votedEntryIds?: string[]; votesLeftToday?: number | null; eligibility?: string | null }

/** A single entry's vote button with the same rules as the gallery (daily cap, account checks; counts stay hidden). */
export function EntryVoteButton({ competitionId, entryId, className }: { competitionId: string; entryId: string; className?: string }) {
  const tr = useTr();
  const toast = useToast();
  const gate = useAuthGate();
  const [state, setState] = useState<VoteState | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<VoteState>(`/competitions/${competitionId}/vote-state`).then(setState).catch(() => setState(null)), [competitionId]);
  useEffect(() => { void load(); }, [load]);

  if (!state?.voting || !state.open) return null;
  const voted = !!state.votedEntryIds?.includes(entryId);

  async function vote() {
    if (!state?.signedIn) { gate.require(tr("Log in to vote. It's free and takes a few seconds.")); return; }
    setBusy(true);
    try {
      await api(`/competitions/${competitionId}/votes`, { method: "POST", body: { entryId } });
      toast("success", tr("Vote counted. Thanks!"));
      await load();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't vote");
    } finally { setBusy(false); }
  }

  return (
    <div className={className}>
      <Button size="lg" className="w-full" variant={voted ? "secondary" : "primary"} disabled={voted || (!!state.signedIn && (!!state.eligibility || state.votesLeftToday === 0))}
        loading={busy} icon={voted ? <Check className="size-5" aria-hidden /> : <Vote className="size-5" aria-hidden />} onClick={() => void vote()}>
        <Tr>{voted ? "You voted for this entry" : "Vote for this entry"}</Tr>
      </Button>
      {state.signedIn && !voted && (state.eligibility || state.votesLeftToday === 0) && (
        <p className="mt-2 text-center text-sm text-ink-300"><Tr>{state.eligibility ?? "You've used all your votes for today. Come back tomorrow."}</Tr></p>
      )}
      {!state.signedIn && <p className="mt-2 text-center text-xs text-ink-400"><Tr>{"One vote per entry per person. Vote counts stay hidden until results."}</Tr></p>}
    </div>
  );
}
