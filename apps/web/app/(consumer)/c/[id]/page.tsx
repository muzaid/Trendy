import { getCountry, JUDGING_LABELS, ordinal, RUBRIC_METHODS, VOTE_METHODS, type JudgingMethod } from "@vybe/domain";
import { CalendarClock, Gavel, ListChecks, Play, ScrollText, ShieldCheck, Trophy, Users } from "lucide-react";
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
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { ShareButton } from "@/components/share/share-button";
import { getFormatLocale } from "@/lib/i18n/server";
import { CountryList, CountryName } from "@/components/i18n/country";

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
  const tr = await getTr();
  const loc = await getFormatLocale();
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
            {detail.preview && <Alert kind="warning" title={tr("Team preview")} className="mb-5"><Tr>{"This competition isn't public yet ("}</Tr><Tr>{String(STATUS_LABEL[c.status] ?? "")}</Tr>).</Alert>}
            <Link href={`/b/${c.business.slug}`} className="inline-flex items-center gap-2 text-sm text-ink-200 hover:text-white">
              <Avatar name={c.business.name} src={c.business.logoUrl} size={28} square /><bdi>{c.business.name}</bdi><VerificationBadge status={c.business.verificationStatus} compact />
            </Link>
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-gold-400/15 px-3 py-1 text-xs font-bold text-gold-300 ring-1 ring-gold-500/30"><Trophy className="size-3.5" aria-hidden /><Tr>{String(STATUS_LABEL[c.status] ?? "")}</Tr></p>
            <h1 className="mt-3 font-display text-4xl font-extrabold text-balance sm:text-5xl"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></h1>
            {c.tagline && <p className="mt-3 max-w-2xl text-lg text-ink-200"><bdi>{c.tagline}</bdi></p>}
            <div className="mt-6 flex flex-wrap items-center gap-5 text-sm text-ink-300">
              {c.status === "active" && <div><p className="mb-1.5 text-xs font-semibold text-ink-400 uppercase"><Tr>{"Entries close in"}</Tr></p><Countdown to={c.endAt} /></div>}
              {c.status === "scheduled" && <div><p className="mb-1.5 text-xs font-semibold text-ink-400 uppercase"><Tr>{"Opens in"}</Tr></p><Countdown to={c.startAt} /></div>}
              <p className="flex items-center gap-1.5"><Users className="size-4" aria-hidden />{c.entries}{" "}<Tr>{"entr"}</Tr><Tr>{c.entries === 1 ? "y" : "ies"}</Tr></p>
              {isPublic && <ShareButton path={`/c/${c.id}`} title={c.title} text={`${c.title} · ${c.business.name}${c.tagline ? ` — ${c.tagline}` : ""}`} image={c.coverUrl} size="sm" label={tr("Share challenge")} />}
            </div>
          </div>
          <EnterPanel detail={detail} />
        </div>
      </section>

      <div className="mx-auto grid grid-cols-1 max-w-6xl gap-10 px-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-12">
          {c.status === "cancelled" && <Alert kind="danger" title={tr("This competition was cancelled")}>{c.cancelReason}</Alert>}

          {results?.finalized && (
            <section aria-labelledby="res">
              <h2 id="res" className="mb-4 flex items-center gap-2 font-display text-2xl font-bold"><Trophy className="size-6 text-gold-400" aria-hidden /><Tr>{"Winners"}</Tr></h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {results.winners.map((w) => (
                  <div key={w.prize.id} className="overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
                    {w.video ? <VideoTile video={w.video} showAuthor={false} className="rounded-none ring-0" /> : <div className="grid aspect-[9/16] place-items-center bg-gradient-to-b from-gold-400/20 to-transparent"><Trophy className="size-10 text-gold-400" aria-hidden /></div>}
                    <div className="p-4">
                      <p className="text-xs font-bold text-gold-300"><Tr>{w.rank ? `${ordinal(w.rank)} place` : w.prize.awardName}</Tr></p>
                      <p className="font-semibold"><Tr>{w.winner ? w.winner.displayName : "Winner"}</Tr>{w.isYou && <span className="ms-1.5 rounded bg-volt-400 px-1.5 text-[10px] font-bold text-ink-950"><Tr>{"YOU"}</Tr></span>}</p>
                      {!w.winner && <p className="text-xs text-ink-400"><Tr>{"Chose not to be named publicly"}</Tr></p>}
                      <p className="mt-1 text-sm text-ink-300"><bdi>{w.prize.title}</bdi></p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-4 flex items-start gap-2 text-sm text-ink-400"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span><Tr>{"Finalised"}</Tr>{" "}{results.finalizedAt ? fmt(results.finalizedAt) : ""}{" "}<Tr>{"under rules v"}</Tr>{results.rulesVersion} ({results.method === "engagement" ? `most ${c.engagementMetric} at close` : JUDGING_LABELS[(results.method ?? method) as JudgingMethod]?.title.toLowerCase() ?? results.method}). {results.participantRewards.toLocaleString(loc)}{" "}<Tr>{"participant reward"}</Tr>{results.participantRewards === 1 ? "" : "s"}{" "}<Tr>{"issued. Winners track delivery in their Prize Vault."}</Tr></span>
              </p>
            </section>
          )}

          <section aria-labelledby="about">
            <h2 id="about" className="font-display text-2xl font-bold"><Tr>{"About the competition"}</Tr></h2>
            <p className="mt-3 leading-relaxed whitespace-pre-line text-ink-200"><bdi>{c.description}</bdi></p>
          </section>

          <section aria-labelledby="prizes">
            <h2 id="prizes" className="mb-4 font-display text-2xl font-bold"><Tr>{"Prizes"}</Tr></h2>
            <div className="space-y-3">
              {ranks.map((p) => <PrizeCard key={p.id} p={p} currency={c.currency} highlight={p.rank === 1} />)}
              {awards.map((p) => <PrizeCard key={p.id} p={p} currency={c.currency} />)}
            </div>
            <p className="mt-3 text-xs text-ink-400"><Tr>{"One prize per person. Values are the sponsor's estimate. “Verified by VYBE” means we reviewed evidence (invoice, inventory or funding) before launch; “Declared by sponsor” means the sponsor confirmed they hold it."}</Tr></p>
          </section>

          {c.reward ? (
            <section aria-labelledby="reward"><h2 id="reward" className="sr-only"><Tr>{"Participant reward"}</Tr></h2><RewardCard r={c.reward} currency={c.currency} /></section>
          ) : (
            <p className="rounded-2xl bg-white/[0.03] p-4 text-sm text-ink-300 ring-1 ring-white/10"><Tr>{"This competition has no participation reward — only the prizes above."}</Tr></p>
          )}

          <section aria-labelledby="how">
            <h2 id="how" className="mb-4 flex items-center gap-2 font-display text-2xl font-bold"><ListChecks className="size-6 text-volt-400" aria-hidden /><Tr>{"How to enter"}</Tr></h2>
            <ol className="space-y-3">
              {[
                c.entryRules.instructions,
                c.entryRules.requiredHashtag ? `Include #${c.entryRules.requiredHashtag} in your caption.` : null,
                `Videos must be ${c.entryRules.minDurationSec}–${c.entryRules.maxDurationSec} seconds${c.entryRules.newVideosOnly ? " and posted after the competition opens" : ""}.`,
                c.entryRules.requireProductTag ? "Say which of the featured products your video shows." : null,
                `Up to ${c.entryRules.maxEntriesPerPerson} entr${c.entryRules.maxEntriesPerPerson === 1 ? "y" : "ies"} per person. The sponsor reviews entries and tells you if one isn't accepted, and why.`,
                c.entryRules.maxParticipants ? `Limited to ${c.entryRules.maxParticipants.toLocaleString("en")} participants, first come first served. A place opens again if all of someone's entries are withdrawn or rejected.` : null,
              ].filter(Boolean).map((s, i) => (
                <li key={i} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold">{i + 1}</span><span className="pt-0.5 text-ink-200">{s}</span></li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="judging">
            <h2 id="judging" className="mb-3 flex items-center gap-2 font-display text-2xl font-bold"><Gavel className="size-6 text-volt-400" aria-hidden /><Tr>{"How winners are chosen"}</Tr></h2>
            {RUBRIC_METHODS.includes(method) ? (
              <>
                {method === "hybrid" && <p className="mb-3 text-ink-200"><strong>{cfg.weights.jury}%</strong>{" "}<Tr>{"jury score and"}</Tr>{" "}<strong>{cfg.weights.votes}%</strong>{" "}<Tr>{"public vote. Votes are scaled against the most-voted entry."}</Tr></p>}
                <p className="text-ink-200"><Tr>{cfg.panelOnly ? "An invited expert panel" : `${c.business.name}'s judges`}</Tr>{" "}<Tr>{"score every accepted entry on:"}</Tr></p>
                <ul className="mt-3 space-y-2">
                  {c.rubric.map((r) => (
                    <li key={r.key} className="flex items-center gap-3 text-sm"><span className="w-40 text-ink-100"><Tr>{String(r.label ?? "")}</Tr></span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-volt-400" style={{ width: `${r.weight}%` }} /></span><span className="w-10 text-end font-semibold text-ink-100">{r.weight}%</span></li>
                  ))}
                </ul>
              </>
            ) : c.judgingMethod === "engagement" ? (
              <p className="text-ink-200"><Tr>{"The accepted entries with the most"}</Tr>{" "}<strong>{c.engagementMetric}</strong>{" "}<Tr>{"when entries close win. Counts are frozen at the deadline, and manipulated engagement is disqualified."}</Tr></p>
            ) : method === "public_vote" ? (
              <p className="text-ink-200"><Tr>{"The public decides: the accepted entries with the most valid votes win."}</Tr></p>
            ) : method === "objective" ? (
              <p className="text-ink-200"><strong>{cfg.objective.metricLabel}</strong>{cfg.objective.unit ? ` (${cfg.objective.unit})` : ""}<Tr>{": the"}</Tr>{" "}<Tr>{cfg.objective.direction === "lower" ? "lowest" : "highest"}</Tr>{" "}<Tr>{"result verified by the sponsor wins. Evidence:"}</Tr>{" "}{cfg.objective.evidenceHelp}</p>
            ) : <p className="text-ink-200"><Tr>{"Winners are drawn at random from accepted entries using an auditable, reproducible method."}</Tr></p>}
            {voting && <p className="mt-3 text-sm text-ink-300"><Tr>{"Voting: verified-email accounts at least"}</Tr>{" "}{cfg.voting.minAccountAgeDays}{" "}<Tr>{"days old, one vote per entry, up to"}</Tr>{" "}{cfg.voting.dailyCap}{" "}<Tr>{"a day. Entrants can't vote for themselves and the sponsor's team can't vote. Counts stay hidden until results; VYBE reviews suspicious voting."}</Tr></p>}
            {RUBRIC_METHODS.includes(method) && <p className="mt-3 text-sm text-ink-300"><Tr>{"Judges declare conflicts of interest and don't score entries they're conflicted on."}</Tr></p>}
            <p className="mt-3 text-sm text-ink-400"><Tr>{"Ties:"}</Tr>{" "}{c.tieRule}{" "}<Tr>{"Results by"}</Tr>{" "}{fmt(c.resultsBy)}<Tr>{". Disqualified entrants can appeal to VYBE."}</Tr></p>
          </section>

          {c.products.length > 0 && (
            <section aria-labelledby="featured">
              <h2 id="featured" className="mb-4 font-display text-2xl font-bold"><Tr>{"Featured products"}</Tr></h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{c.products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
            </section>
          )}

          {gallery.data.length > 0 && (
            <section aria-labelledby="gallery">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="gallery" className="font-display text-2xl font-bold"><Tr>{"Entries"}</Tr></h2>
                  <p className="mt-1 text-sm text-ink-300"><Tr>{"Watch, like, comment and share the entries you love."}</Tr></p>
                </div>
                <Link href={`/c/${c.id}/watch`} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-ink-100"><Play className="size-4" aria-hidden /><Tr>{"Watch all entries"}</Tr></Link>
              </div>
              {voting ? <VoteGallery competitionId={c.id} videos={gallery.data} entries={gallery.entries} />
                : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{gallery.data.map((v) => <VideoTile key={v.id} video={v} href={`/c/${c.id}/watch?v=${v.id}`} />)}</div>}
            </section>
          )}
        </div>

        <aside className="space-y-6 lg:pt-2">
          <section className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="facts">
            <h2 id="facts" className="flex items-center gap-2 font-display text-lg font-semibold"><CalendarClock className="size-5 text-volt-400" aria-hidden /><Tr>{"Key facts"}</Tr></h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-ink-400"><Tr>{"Opens"}</Tr></dt><dd className="text-ink-100">{fmt(c.startAt)}</dd></div>
              <div><dt className="text-ink-400"><Tr>{"Closes"}</Tr></dt><dd className="text-ink-100">{fmt(c.endAt)}</dd></div>
              <div><dt className="text-ink-400"><Tr>{"Results by"}</Tr></dt><dd className="text-ink-100">{fmt(c.resultsBy)}</dd></div>
              <div><dt className="text-ink-400"><Tr>{"Who can enter"}</Tr></dt><dd className="text-ink-100"><Tr>{"Aged"}</Tr>{" "}{c.eligibility.minAge}{c.eligibility.maxAge ? `–${c.eligibility.maxAge}` : "+"}{" "}<Tr>{"in"}</Tr>{" "}<CountryList codes={c.eligibility.countries} />{c.eligibility.mustFollowBusiness ? `, following ${c.business.name}` : ""}{c.eligibility.minAccountAgeDays ? `, account ${c.eligibility.minAccountAgeDays}+ days old` : ""}</dd></div>
              <div><dt className="text-ink-400"><Tr>{"Purchase"}</Tr></dt><dd className="text-ink-100"><Tr>{c.eligibility.requiresPurchase ? "Required where legally permitted" : "No purchase necessary"}</Tr></dd></div>
            </dl>
          </section>
          <details id="rules" className="group rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-display text-lg font-semibold"><ScrollText className="size-5 text-volt-400" aria-hidden /><Tr>{"Official rules"}</Tr>{" "}<span className="ms-auto text-xs font-normal text-ink-400">v<Tr>{c.rulesVersion || "draft"}</Tr></span></summary>
            <ol className="mt-4 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink-300">{c.officialRules.map((l, i) => <li key={i}>{l}</li>)}</ol>
          </details>
        </aside>
      </div>
    </div>
  );
}
