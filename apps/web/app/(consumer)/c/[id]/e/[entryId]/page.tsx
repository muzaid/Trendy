import { formatMoney } from "@vybe/domain";
import { ArrowRight, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Countdown } from "@/components/competition/countdown";
import { EntryVoteButton } from "@/components/competition/entry-vote-button";
import { ShareButton } from "@/components/share/share-button";
import { Avatar } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import type { PublicEntry } from "@/lib/entry-types";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import { shareMeta } from "@/lib/share-meta";
import { Tr } from "@/components/i18n/tr";
import { ShareVisit } from "@/components/share/share-visit";
import { getTr } from "@/lib/i18n/server";

const UUID = /^[0-9a-f-]{36}$/i;

async function load(id: string, entryId: string) {
  if (!UUID.test(id) || !UUID.test(entryId)) notFound();
  try {
    return await serverApi<PublicEntry>(`/competitions/${id}/entries/${entryId}/public`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string; entryId: string }> }): Promise<Metadata> {
  const { id, entryId } = await params;
  const { video: v, competition: c } = await load(id, entryId);
  const who = v.creator.displayName;
  return shareMeta(
    c.votingOpen ? `Vote for ${who} in ${c.title}` : `${who}'s entry in ${c.title}`,
    c.votingOpen ? `Tap to vote for ${who}'s entry in ${c.business.name}'s challenge on VYBE.` : `Watch ${who}'s entry in ${c.business.name}'s challenge on VYBE.`,
    "video.other",
  );
}

/** The shareable page for one entry: watch it, vote for it, then enter yourself. */
export default async function EntryPage({ params }: { params: Promise<{ id: string; entryId: string }> }) {
  const tr = await getTr();
  const { id, entryId } = await params;
  const [{ video: v, competition: c }, me] = await Promise.all([load(id, entryId), getMe().catch(() => null)]);
  const top = c.prizes.filter((p) => p.kind === "rank").sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
  const mine = v.viewer.isOwner;
  const sharePath = `/c/${c.id}/e/${entryId}`;
  return (
    <div className="mx-auto grid max-w-5xl grid-cols-1 gap-8 px-5 py-8 md:grid-cols-[minmax(0,420px)_1fr] md:items-start">
      <ShareVisit videoId={v.id} />
      <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-[2rem] bg-black ring-1 ring-white/10">
        <video src={v.playbackUrl} poster={v.posterUrl ?? undefined} controls playsInline loop preload="metadata" className="aspect-[9/16] w-full object-cover"
          aria-label={tr(v.altText ?? v.caption ?? "Competition entry")} />
      </div>

      <div className="space-y-6">
        <Link href={`/b/${c.business.slug}`} className="inline-flex items-center gap-2 text-sm text-ink-300 hover:text-white">
          <Avatar name={c.business.name} src={c.business.logoUrl} size={28} square /><bdi>{c.business.name}</bdi>
        </Link>
        <div>
          <p className="text-sm font-semibold text-volt-400"><Tr>{mine ? "Your entry" : `An entry by ${v.creator.displayName}`}</Tr></p>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-balance sm:text-4xl"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></h1>
          {v.caption && <p className="mt-3 text-ink-200"><bdi>{v.caption}</bdi></p>}
        </div>

        {c.votingOpen ? (
          <section aria-label={tr("Vote")} className="space-y-3 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
            <p className="font-display text-lg font-semibold"><Tr>{mine ? "Ask friends to vote for you" : `Help ${v.creator.displayName} win`}</Tr></p>
            {!mine && <EntryVoteButton competitionId={c.id} entryId={entryId} />}
            {c.endAt && <div className="text-sm text-ink-300"><p className="mb-1.5 text-xs font-semibold text-ink-400 uppercase"><Tr>{"Voting closes in"}</Tr></p><Countdown to={c.endAt} /></div>}
            <ShareButton path={sharePath} image={v.posterUrl} videoId={v.id} title={`Vote for ${mine ? "me" : v.creator.displayName} in ${c.title}`}
              text={mine ? `I entered ${c.title} on VYBE. Tap to vote for my entry!` : `Vote for ${v.creator.displayName} in ${c.title} on VYBE`}
              label={tr(mine ? "Share: ask friends to vote" : "Share this entry")} variant={mine ? "primary" : "secondary"} />
          </section>
        ) : (
          <section className="rounded-3xl bg-white/[0.03] p-5 text-sm text-ink-300 ring-1 ring-white/10">
            <Tr>{c.status === "active" ? "Winners in this challenge are picked by the judges, not by votes." : "Entries for this challenge are closed."}</Tr>
            <ShareButton path={sharePath} image={v.posterUrl} videoId={v.id} title={`${v.creator.displayName}'s entry in ${c.title}`} text={`Watch this entry in ${c.title} on VYBE`} label={tr("Share this entry")} variant="secondary" className="mt-4" />
          </section>
        )}

        <section className="flex flex-col gap-3 rounded-3xl bg-gold-400/10 p-5 ring-1 ring-gold-500/30">
          <p className="flex items-center gap-2 font-display text-lg font-semibold"><Trophy className="size-5 text-gold-300" aria-hidden />
            <Tr>{top ? `Top prize: ${top.valueMinor ? formatMoney(top.valueMinor, c.currency) : top.title}` : "Real prizes from a real business"}</Tr>
          </p>
          {c.reward && <p className="text-sm text-ink-200"><Tr>{"Every eligible entrant also gets:"}</Tr>{" "}<bdi>{c.reward.title}</bdi>.</p>}
          <div className="flex flex-wrap gap-3">
            {c.status === "active" && <ButtonLink href={me ? `/create?competition=${c.id}` : `/signup?next=${encodeURIComponent(`/create?competition=${c.id}`)}`} icon={<ArrowRight className="size-4" aria-hidden />}><Tr>{"Enter this challenge"}</Tr></ButtonLink>}
            <ButtonLink href={`/c/${c.id}#gallery`} variant="secondary"><Tr>{"See all entries"}</Tr></ButtonLink>
          </div>
        </section>
      </div>
    </div>
  );
}
