"use client";

import clsx from "clsx";
import { Check, Vote } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useAuthGate } from "@/components/video/auth-gate";
import { VideoTile } from "@/components/video/video-tile";
import { api, ApiError } from "@/lib/api";
import type { VideoDto } from "@/lib/types";
import { useTr } from "@/components/i18n/provider";
import { Tr } from "@/components/i18n/tr";

interface VoteState { voting: boolean; open?: boolean; signedIn?: boolean; votedEntryIds?: string[]; votesLeftToday?: number | null; eligibility?: string | null; rules?: { dailyCap: number } }

/** Entry gallery with vote buttons (public-vote and hybrid competitions). Counts stay hidden until results. */
export function VoteGallery({ competitionId, videos, entries }: { competitionId: string; videos: VideoDto[]; entries: { entryId: string; videoId: string }[] }) {
  const tr = useTr();
  const toast = useToast();
  const gate = useAuthGate();
  const [state, setState] = useState<VoteState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api<VoteState>(`/competitions/${competitionId}/vote-state`).then(setState).catch(() => setState(null)), [competitionId]);
  useEffect(() => { void load(); }, [load]);

  async function vote(entryId: string) {
    if (!state?.signedIn) { gate.require(tr("Log in to vote")); return; }
    setBusy(entryId);
    try {
      await api(`/competitions/${competitionId}/votes`, { method: "POST", body: { entryId } });
      toast("success", tr("Vote counted"));
      await load();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't vote");
    } finally { setBusy(null); }
  }

  const open = !!state?.open;
  return (
    <div>
      {open && (
        <p className="mb-4 flex items-center gap-2 rounded-2xl bg-volt-400/10 p-3 text-sm text-ink-100 ring-1 ring-volt-400/30">
          <Vote className="size-4 shrink-0 text-volt-400" aria-hidden />
          <Tr>{!state?.signedIn ? "Log in to vote for your favourite entries." : state.eligibility ? state.eligibility : `You have ${state.votesLeftToday} of ${state.rules?.dailyCap} votes left today. One vote per entry.`}</Tr>
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {videos.map((v) => {
          const entryId = entries.find((e) => e.videoId === v.id)?.entryId;
          const voted = !!entryId && !!state?.votedEntryIds?.includes(entryId);
          return (
            <div key={v.id} className="space-y-2">
              <VideoTile video={v} href={`/c/${competitionId}/watch?v=${v.id}`} />
              {open && entryId && (
                <Button size="sm" variant={voted ? "secondary" : "primary"} className={clsx("w-full", voted && "pointer-events-none")} disabled={voted || (!!state?.signedIn && (!!state.eligibility || state.votesLeftToday === 0))}
                  loading={busy === entryId} icon={voted ? <Check className="size-4" aria-hidden /> : <Vote className="size-4" aria-hidden />} onClick={() => void vote(entryId)}
                  aria-label={voted ? `You voted for this entry: ${v.caption.slice(0, 40) || "untitled"}` : `Vote for this entry: ${v.caption.slice(0, 40) || "untitled"}`}>
                  <Tr>{voted ? "Voted" : "Vote"}</Tr>
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
