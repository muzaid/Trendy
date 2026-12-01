import { getCountry, JUDGING_LABELS, ordinal, RUBRIC_METHODS, VOTE_METHODS, type JudgingMethod } from "@vybe/domain";
import { CalendarClock, Gavel, ListChecks, ScrollText, ShieldCheck, Trophy, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Countdown } from "@/components/competition/countdown";
import { PrizeCard, RewardCard } from "@/components/competition/prize-bits";
import { ProductCard } from "@/components/product/product-card";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { VideoTile } from "@/components/video/video-tile";
import { STATUS_LABEL, type CompetitionDetail, type Results } from "@/lib/competition-types";
import { serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import { EnterPanel } from "./enter-panel";
import { VoteGallery } from "./vote-gallery";
import { shareMeta } from "@/lib/share-meta";
import { LocalTime } from "@/components/ui/local-time";

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return await serverApi<CompetitionDetail>(`/competitions/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { competition: c } = await load((await params).id);
  return shareMeta(`${c.title} · ${c.business.name}`, c.tagline || c.description.slice(0, 160));
}

const fmt = (iso: string | null) => (iso ? <LocalTime iso={iso} /> : "TBC");

export default async function CompetitionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await load(id);
  const c = detail.competition;
  const isPublic = !detail.preview;
  const [gallery, results] = await Promise.all([
    isPublic ? serverApi<{ data: VideoDto[]; entries: { entryId: string; videoId: string }[] }>(`/competitions/${id}/gallery`) : Promise.resolve({ data: [] as VideoDto[], entries: [] }),
    c.status === "finalized" ? serverApi<Results>(`/competitions/${id}/results`) : Promise.resolve(null),
  ]);
  const ranks = c.prizes.filter((p) => p.kind === "rank");
  const awards = c.prizes.filter((p) => p.kind === "award");
  const method = c.judgingMethod as JudgingMethod;
  const cfg = c.judgingConfig;
  const voting = VOTE_METHODS.includes(method);

  return (
    <div className="pb-16">
      {/* hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0">
          {c.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.coverUrl} alt="" className="size-full object-cover opacity-40" />
          ) : (
            <div className="size-full bg-[radial-gradient(60%_90%_at_10%_0%,#f7c54840,transparent_60%),radial-gradient(60%_90%_at_100%_100%,#c8ff3c26,transparent_60%)]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-ink-950/30 via-ink-950/70 to-ink-950" />
        </div>
        <div className="relative mx-auto grid grid-cols-1 max-w-6xl gap-8 px-5 pt-10 pb-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-end">
          <div>
            {detail.preview && <Alert kind="warning" title="Team preview" className="mb-5">This competition isn&apos;t public yet ({STATUS_LABEL[c.status]}).</Alert>}
            <Link href={`/b/${c.business.slug}`} className="inline-flex items-center gap-2 text-sm text-ink-200 hover:text-white">
              <Avatar name={c.business.name} src={c.business.logoUrl} size={28} square />{c.business.name}<VerificationBadge status={c.business.verificationStatus} compact />
            </Link>
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-gold-400/15 px-3 py-1 text-xs font-bold text-gold-300 ring-1 ring-gold-500/30"><Trophy className="size-3.5" aria-hidden />{STATUS_LABEL[c.status]}</p>
            <h1 className="mt-3 font-display text-4xl font-extrabold text-balance sm:text-5xl">{c.title}</h1>
            {c.tagline && <p className="mt-3 max-w-2xl text-lg text-ink-200">{c.tagline}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-5 text-sm text-ink-300">
              {c.status === "active" && <div><p className="mb-1.5 text-xs font-semibold text-ink-400 uppercase">Entries close in</p><Countdown to={c.endAt} /></div>}
              {c.status === "scheduled" && <div><p className="mb-1.5 text-xs font-semibold text-ink-400 uppercase">Opens in</p><Countdown to={c.startAt} /></div>}
              <p className="flex items-center gap-1.5"><Users className="size-4" aria-hidden />{c.entries} entr{c.entries === 1 ? "y" : "ies"}</p>
            </div>
          </div>
          <EnterPanel detail={detail} />
        </div>
      </section>

      <div className="mx-auto grid grid-cols-1 max-w-6xl gap-10 px-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-12">
          {c.status === "cancelled" && <Alert kind="danger" title="This competition was cancelled">{c.cancelReason}</Alert>}

          {results?.finalized && (
            <section aria-labelledby="res">
              <h2 id="res" className="mb-4 flex items-center gap-2 font-display text-2xl font-bold"><Trophy className="size-6 text-gold-400" aria-hidden />Winners</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {results.winners.map((w) => (
                  <div key={w.prize.id} className="overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
                    {w.video ? <VideoTile video={w.video} showAuthor={false} className="rounded-none ring-0" /> : <div className="grid aspect-[9/16] place-items-center bg-gradient-to-b from-gold-400/20 to-transparent"><Trophy className="size-10 text-gold-400" aria-hidden /></div>}
                    <div className="p-4">
                      <p className="text-xs font-bold text-gold-300">{w.rank ? `${ordinal(w.rank)} place` : w.prize.awardName}</p>
                      <p className="font-semibold">{w.winner ? w.winner.displayName : "Winner"}{w.isYou && <span className="ms-1.5 rounded bg-volt-400 px-1.5 text-[10px] font-bold text-ink-950">YOU</span>}</p>
                      {!w.winner && <p className="text-xs text-ink-400">Chose not to be named publicly</p>}
                      <p className="mt-1 text-sm text-ink-300">{w.prize.title}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 flex items-start gap-2 text-sm text-ink-400"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>Finalised {results.finalizedAt ? fmt(results.finalizedAt) : ""} under rules v{results.rulesVersion} ({results.method === "engagement" ? `most ${c.engagementMetric} at close` : JUDGING_LABELS[(results.method ?? method) as JudgingMethod]?.title.toLowerCase() ?? results.method}). {results.participantRewards.toLocaleString("en")} participant reward{results.participantRewards === 1 ? "" : "s"} issued. Winners track delivery in their Prize Vault.</span>
              </p>
            </section>
          )}

          <section aria-labelledby="about">
            <h2 id="about" className="font-display text-2xl font-bold">About the competition</h2>
            <p className="mt-3 leading-relaxed whitespace-pre-line text-ink-200">{c.description}</p>
          </section>

          <section aria-labelledby="prizes">
            <h2 id="prizes" className="mb-4 font-display text-2xl font-bold">Prizes</h2>
            <div className="space-y-3">
              {ranks.map((p) => <PrizeCard key={p.id} p={p} currency={c.currency} highlight={p.rank === 1} />)}
              {awards.map((p) => <PrizeCard key={p.id} p={p} currency={c.currency} />)}
            </div>
            <p className="mt-3 text-xs text-ink-400">One prize per person. Values are the sponsor&apos;s estimate. “Verified by VYBE” means we reviewed evidence (invoice, inventory or funding) before launch; “Declared by sponsor” means the sponsor confirmed they hold it.</p>
          </section>

          {c.reward ? (
            <section aria-labelledby="reward"><h2 id="reward" className="sr-only">Participant reward</h2><RewardCard r={c.reward} currency={c.currency} /></section>
          ) : (
            <p className="rounded-2xl bg-white/[0.03] p-4 text-sm text-ink-300 ring-1 ring-white/10">This competition has no participation reward — only the prizes above.</p>
          )}

          <section aria-labelledby="how">
            <h2 id="how" className="mb-4 flex items-center gap-2 font-display text-2xl font-bold"><ListChecks className="size-6 text-volt-400" aria-hidden />How to enter</h2>
            <ol className="space-y-3">
              {[
                c.entryRules.instructions,
                c.entryRules.requiredHashtag ? `Include #${c.entryRules.requiredHashtag} in your caption.` : null,
                `Videos must be ${c.entryRules.minDurationSec}–${c.entryRules.maxDurationSec} seconds${c.entryRules.newVideosOnly ? " and posted after the competition opens" : ""}.`,
                c.entryRules.requireProductTag ? "Say which of the featured products your video shows." : null,
                `Up to ${c.entryRules.maxEntriesPerPerson} entr${c.entryRules.maxEntriesPerPerson === 1 ? "y" : "ies"} per person. The sponsor reviews entries and tells you if one isn't accepted, and why.`,
              ].filter(Boolean).map((s, i) => (
                <li key={i} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold">{i + 1}</span><span className="pt-0.5 text-ink-200">{s}</span></li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="judging">
            <h2 id="judging" className="mb-3 flex items-center gap-2 font-display text-2xl font-bold"><Gavel className="size-6 text-volt-400" aria-hidden />How winners are chosen</h2>
            {RUBRIC_METHODS.includes(method) ? (
              <>
                {method === "hybrid" && <p className="mb-3 text-ink-200"><strong>{cfg.weights.jury}%</strong> jury score and <strong>{cfg.weights.votes}%</strong> public vote. Votes are scaled against the most-voted entry.</p>}
                <p className="text-ink-200">{cfg.panelOnly ? "An invited expert panel" : `${c.business.name}'s judges`} score every accepted entry on:</p>
                <ul className="mt-3 space-y-2">
                  {c.rubric.map((r) => (
                    <li key={r.key} className="flex items-center gap-3 text-sm"><span className="w-40 text-ink-100">{r.label}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-volt-400" style={{ width: `${r.weight}%` }} /></span><span className="w-10 text-end font-semibold text-ink-100">{r.weight}%</span></li>
                  ))}
                </ul>
              </>
            ) : c.judgingMethod === "engagement" ? (
              <p className="text-ink-200">The accepted entries with the most <strong>{c.engagementMetric}</strong> when entries close win. Counts are frozen at the deadline, and manipulated engagement is disqualified.</p>
            ) : method === "public_vote" ? (
              <p className="text-ink-200">The public decides: the accepted entries with the most valid votes win.</p>
            ) : method === "objective" ? (
              <p className="text-ink-200"><strong>{cfg.objective.metricLabel}</strong>{cfg.objective.unit ? ` (${cfg.objective.unit})` : ""}: the {cfg.objective.direction === "lower" ? "lowest" : "highest"} result verified by the sponsor wins. Evidence: {cfg.objective.evidenceHelp}</p>
            ) : <p className="text-ink-200">Winners are drawn at random from accepted entries using an auditable, reproducible method.</p>}
            {voting && <p className="mt-3 text-sm text-ink-300">Voting: verified-email accounts at least {cfg.voting.minAccountAgeDays} days old, one vote per entry, up to {cfg.voting.dailyCap} a day. Entrants can&apos;t vote for themselves and the sponsor&apos;s team can&apos;t vote. Counts stay hidden until results; VYBE reviews suspicious voting.</p>}
            {RUBRIC_METHODS.includes(method) && <p className="mt-3 text-sm text-ink-300">Judges declare conflicts of interest and don&apos;t score entries they&apos;re conflicted on.</p>}
            <p className="mt-3 text-sm text-ink-400">Ties: {c.tieRule} Results by {fmt(c.resultsBy)}. Disqualified entrants can appeal to VYBE.</p>
          </section>

          {c.products.length > 0 && (
            <section aria-labelledby="featured">
              <h2 id="featured" className="mb-4 font-display text-2xl font-bold">Featured products</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{c.products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
            </section>
          )}

          {gallery.data.length > 0 && (
            <section aria-labelledby="gallery">
              <h2 id="gallery" className="mb-4 font-display text-2xl font-bold">Entries</h2>
              {voting ? <VoteGallery competitionId={c.id} videos={gallery.data} entries={gallery.entries} />
                : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{gallery.data.map((v) => <VideoTile key={v.id} video={v} />)}</div>}
            </section>
          )}
        </div>

        <aside className="space-y-6 lg:pt-2">
          <section className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="facts">
            <h2 id="facts" className="flex items-center gap-2 font-display text-lg font-semibold"><CalendarClock className="size-5 text-volt-400" aria-hidden />Key facts</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-ink-400">Opens</dt><dd className="text-ink-100">{fmt(c.startAt)}</dd></div>
              <div><dt className="text-ink-400">Closes</dt><dd className="text-ink-100">{fmt(c.endAt)}</dd></div>
              <div><dt className="text-ink-400">Results by</dt><dd className="text-ink-100">{fmt(c.resultsBy)}</dd></div>
              <div><dt className="text-ink-400">Who can enter</dt><dd className="text-ink-100">Aged {c.eligibility.minAge}{c.eligibility.maxAge ? `–${c.eligibility.maxAge}` : "+"} in {c.eligibility.countries.map((x) => getCountry(x)?.name ?? x).join(", ")}{c.eligibility.mustFollowBusiness ? `, following ${c.business.name}` : ""}{c.eligibility.minAccountAgeDays ? `, account ${c.eligibility.minAccountAgeDays}+ days old` : ""}</dd></div>
              <div><dt className="text-ink-400">Purchase</dt><dd className="text-ink-100">{c.eligibility.requiresPurchase ? "Required where legally permitted" : "No purchase necessary"}</dd></div>
            </dl>
          </section>
          <details id="rules" className="group rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-display text-lg font-semibold"><ScrollText className="size-5 text-volt-400" aria-hidden />Official rules <span className="ms-auto text-xs font-normal text-ink-400">v{c.rulesVersion || "draft"}</span></summary>
            <ol className="mt-4 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink-300">{c.officialRules.map((l, i) => <li key={i}>{l}</li>)}</ol>
          </details>
        </aside>
      </div>
    </div>
  );
}
