"use client";

import { CheckCircle2, Clock3, Gift, Lock, PartyPopper, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useAuthGate } from "@/components/video/auth-gate";
import { api, ApiError } from "@/lib/api";
import type { CompetitionDetail } from "@/lib/competition-types";
import { LocalTime } from "@/components/ui/local-time";
import { Tr } from "@/components/i18n/tr";
import { PlacesLeft } from "@/components/competition/places-left";
import { useTr } from "@/components/i18n/provider";
import { useFormatLocale } from "@/components/i18n/provider";

const ENTRY_LABEL: Record<string, string> = { submitted: "Waiting for review", under_review: "Being reviewed", accepted: "Accepted", rejected: "Not accepted", withdrawn: "Withdrawn" };

export function EnterPanel({ detail }: { detail: CompetitionDetail }) {
  const loc = useFormatLocale();
  const tr = useTr();
  const c = detail.competition;
  const v = detail.viewer;
  const gate = useAuthGate();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const live = (v?.entries ?? []).filter((e) => e.status !== "withdrawn" && e.status !== "rejected");
  const canAddMore = live.length < c.entryRules.maxEntriesPerPerson;
  const won = v?.awards.filter((a) => a.kind === "prize") ?? [];
  const rewarded = v?.awards.some((a) => a.kind === "participant_reward");

  async function withdraw(id: string) {
    setBusy(id);
    try {
      await api(`/entries/${id}/withdraw`, { method: "POST" });
      toast("success", tr("Entry withdrawn"));
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't withdraw");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-3xl bg-ink-900/90 p-5 shadow-pop ring-1 ring-white/10 backdrop-blur">
      <PlacesLeft places={c.places} status={c.status} variant="panel" className="mb-4" />
      {c.reward && (
        <p className="mb-4 flex items-start gap-2 rounded-2xl bg-volt-400/10 p-3 text-sm text-ink-100 ring-1 ring-volt-400/30">
          <Gift className="mt-0.5 size-4 shrink-0 text-volt-400" aria-hidden />
          <span><Tr>{"Every eligible finisher gets"}</Tr>{" "}<strong><bdi>{c.reward.title}</bdi></strong>{" "}<Tr>{"— first"}</Tr>{" "}{c.reward.cap.toLocaleString(loc)}<Tr>{", one per person."}</Tr></span>
        </p>
      )}

      {/* outcome */}
      {(won.length > 0 || rewarded) && (
        <div className="mb-4 rounded-2xl bg-gold-400/15 p-4 ring-1 ring-gold-500/30">
          <p className="flex items-center gap-2 font-display text-lg font-bold text-gold-300"><PartyPopper className="size-5" aria-hidden /><Tr>{won.length ? "You won!" : "You earned the participant reward"}</Tr></p>
          <p className="mt-1 text-sm text-ink-200">{won.length ? `${c.prizes.find((p) => p.id === won[0]!.prizeId)?.title ?? "A prize"}${rewarded ? ` + ${c.reward?.title}` : ""}.` : c.reward?.title}</p>
          <p className="mt-2 text-xs text-ink-400"><Tr>{"Claim it and track delivery in your"}</Tr>{" "}<a href="/me/rewards" className="font-semibold text-gold-300 underline"><Tr>{"Prize Vault"}</Tr></a>.</p>
        </div>
      )}

      {/* my entries */}
      {v && v.entries.length > 0 && (
        <div className="mb-4">
          <p className="mb-2 text-xs font-semibold text-ink-400 uppercase"><Tr>{"Your entries"}</Tr></p>
          <ul className="space-y-2">
            {v.entries.map((e) => (
              <li key={e.id} className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2 text-sm">
                {e.status === "accepted" ? <CheckCircle2 className="size-4 text-success-500" aria-hidden /> : e.status === "rejected" ? <XCircle className="size-4 text-danger-500" aria-hidden /> : <Clock3 className="size-4 text-gold-400" aria-hidden />}
                <span className="flex-1">{ENTRY_LABEL[e.status] ?? e.status}{e.rejectionReason && <span className="block text-xs text-ink-400">{e.rejectionReason}</span>}</span>
                {c.status === "active" && ["submitted", "under_review", "accepted"].includes(e.status) && (
                  <Button size="sm" variant="ghost" className="text-ink-300" loading={busy === e.id} onClick={() => withdraw(e.id)}><Tr>{"Withdraw"}</Tr></Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* primary action */}
      {c.status === "active" ? (
        !v ? (
          <Button size="lg" className="w-full" onClick={() => gate.require(tr("Log in to enter this competition"))}><Tr>{"Enter the competition"}</Tr></Button>
        ) : !v.eligibility.eligible ? (
          <div>
            <p className="flex items-center gap-2 font-semibold"><Lock className="size-4 text-ink-400" aria-hidden /><Tr>{"You can't enter this one"}</Tr></p>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ink-300">{v.eligibility.reasons.map((r) => <li key={r.code}><Tr>{r.message}</Tr></li>)}</ul>
          </div>
        ) : canAddMore ? (
          c.judgingMethod === "objective" ? (
            <ButtonLink href={`/c/${c.id}/enter`} size="lg" className="w-full"><Tr>{live.length ? "Enter another video" : "Enter the competition"}</Tr></ButtonLink>
          ) : (
            // One step: film or upload, then "Post & enter". Videos already posted can still be entered from the full form.
            <div className="space-y-2">
              <ButtonLink href={`/create?competition=${c.id}`} size="lg" className="w-full"><Tr>{live.length ? "Film another entry" : "Join now: film your entry"}</Tr></ButtonLink>
              <a href={`/c/${c.id}/enter`} className="block text-center text-sm text-ink-300 underline hover:text-white"><Tr>{"or enter with a video you've already posted"}</Tr></a>
            </div>
          )
        ) : (
          <p className="text-sm text-ink-300"><Tr>{"You've used all"}</Tr>{" "}{c.entryRules.maxEntriesPerPerson}{" "}<Tr>{"entr"}</Tr><Tr>{c.entryRules.maxEntriesPerPerson === 1 ? "y" : "ies"}</Tr><Tr>{". Good luck!"}</Tr></p>
        )
      ) : c.status === "scheduled" ? (
        <p className="text-sm text-ink-200"><Tr>{"Entries open"}</Tr>{" "}<LocalTime iso={c.startAt} />. <Tr>{v && !v.eligibility.eligible ? "Heads up: you're not eligible for this one." : ""}</Tr></p>
      ) : c.status === "finalized" ? (
        <p className="text-sm text-ink-200"><Tr>{"Results are in — see the winners below."}</Tr></p>
      ) : c.status === "cancelled" ? (
        <p className="text-sm text-ink-200"><Tr>{"This competition was cancelled."}</Tr></p>
      ) : (
        <p className="text-sm text-ink-200"><Tr>{"Entries are closed. Results by"}</Tr>{" "}<Tr>{c.resultsBy ? <LocalTime iso={c.resultsBy} style="date" /> : "soon"}</Tr>.</p>
      )}
    </div>
  );
}
