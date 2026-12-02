"use client";

import { BarChart3, Download, ImageIcon, PartyPopper } from "lucide-react";
import { useEffect, useState } from "react";
import { Tr } from "@/components/i18n/tr";
import { useLocale, useTr } from "@/components/i18n/provider";
import { ShareButton } from "@/components/share/share-button";
import { ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { makeStoryCard } from "@/lib/story-card";

export interface CelebrationEntry {
  entryId: string;
  status: string;
  videoId: string;
  posterUrl: string | null;
  competition: { id: string; title: string; business: string; voting: boolean };
}

/** Where an entry is shared to: its entry page once accepted (with voting when votes decide), else the video. */
export const entrySharePath = (e: Pick<CelebrationEntry, "status" | "entryId" | "videoId"> & { competitionId: string }) =>
  e.status === "accepted" ? `/c/${e.competitionId}/e/${e.entryId}` : `/v/${e.videoId}`;

/** A 9:16 story card for Instagram / TikTok / WhatsApp Status, shared as a file or downloaded. */
export function StoryCardButton({ entry, className }: { entry: CelebrationEntry; className?: string }) {
  const tr = useTr();
  const locale = useLocale();
  const toast = useToast();
  const [card, setCard] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (card) URL.revokeObjectURL(card.url); }, [card]);

  async function make() {
    setBusy(true);
    try {
      const blob = await makeStoryCard({
        posterUrl: entry.posterUrl, challenge: entry.competition.title, business: entry.competition.business,
        cta: tr(entry.competition.voting ? "Vote for me" : "Watch my entry"), scanLabel: tr("Scan to watch on VYBE"),
        url: `${window.location.origin}${entrySharePath({ ...entry, competitionId: entry.competition.id })}`, rtl: locale !== "en",
      });
      setCard({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast("error", tr("Couldn't make the story card"));
    } finally { setBusy(false); }
  }

  async function deliver() {
    if (!card) return;
    const file = new File([card.blob], "vybe-story.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: entry.competition.title }); return; } catch { /* dismissed: fall back to download */ }
    }
    const a = document.createElement("a");
    a.href = card.url;
    a.download = "vybe-story.png";
    a.click();
  }

  return (
    <div className={className}>
      {card ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.url} alt={tr("Story card preview")} className="h-36 w-auto rounded-xl ring-1 ring-white/15" />
          <div className="space-y-2 text-start">
            <p className="text-sm text-ink-300"><Tr>{"Post it to your Story, then add a link sticker or let people scan the code."}</Tr></p>
            <button type="button" onClick={() => void deliver()} className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink-950"><Download className="size-4" aria-hidden /><Tr>{"Save story card"}</Tr></button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => void make()} disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white/10 px-4 py-3 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-60">
          <ImageIcon className="size-4" aria-hidden />{busy ? <Tr>{"Making your story card…"}</Tr> : <Tr>{"Make a story card"}</Tr>}
        </button>
      )}
    </div>
  );
}

/** Shown right after "Post & enter": celebrate, then make sharing the obvious next step. */
export function EntryCelebration({ entry }: { entry: CelebrationEntry }) {
  const tr = useTr();
  const path = entrySharePath({ ...entry, competitionId: entry.competition.id });
  return (
    <div className="mx-auto max-w-lg rounded-[2rem] bg-[radial-gradient(80%_60%_at_50%_0%,#c8ff3c26,transparent_70%)] p-6 text-center ring-1 ring-volt-400/30 sm:p-8">
      <PartyPopper className="mx-auto size-12 text-volt-400" aria-hidden />
      <h2 className="mt-3 font-display text-3xl font-extrabold"><Tr>{"You're in!"}</Tr></h2>
      <p className="mt-2 text-ink-300">
        <Tr>{entry.status === "accepted" ? "Your video is posted and your entry is accepted." : "Your video is posted and your entry is with the business for a quick review."}</Tr>
      </p>
      {entry.posterUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={entry.posterUrl} alt="" className="mx-auto mt-5 h-56 rounded-2xl object-cover ring-1 ring-white/15" />
      )}
      <p className="mt-5 text-sm font-semibold"><Tr>{entry.competition.voting ? "Votes decide the winners. Ask your friends to vote for you!" : "Show your entry to friends and followers."}</Tr></p>
      <ShareButton variant="primary" size="lg" className="mt-3 w-full" label={tr("Share your entry")} path={path} title={entry.competition.title}
        text={entry.competition.voting ? `${tr("I entered")} ${entry.competition.title} ${tr("on VYBE. Tap to vote for my entry!")}` : `${tr("I entered")} ${entry.competition.title} ${tr("on VYBE. Watch my entry!")}`}
        image={entry.posterUrl} videoId={entry.videoId} />
      <StoryCardButton entry={entry} className="mt-3" />
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <ButtonLink href={`/me/entries/${entry.entryId}`} variant="secondary" icon={<BarChart3 className="size-4" aria-hidden />}><Tr>{"See your entry stats"}</Tr></ButtonLink>
        <ButtonLink href={`/c/${entry.competition.id}`} variant="secondary"><Tr>{"Back to the competition"}</Tr></ButtonLink>
      </div>
    </div>
  );
}
