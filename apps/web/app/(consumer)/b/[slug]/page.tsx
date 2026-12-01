import { getCountry } from "@vybe/domain";
import clsx from "clsx";
import { CalendarDays, Clapperboard, Globe, MapPin, Radio, Settings2, ShoppingBag, Trophy, BadgeCheck } from "lucide-react";
import { CompetitionCard } from "@/components/competition/competition-card";
import type { CompetitionCard as CompetitionCardData } from "@/lib/competition-types";
import { ProductCard } from "@/components/product/product-card";
import { TrackView } from "@/components/product/track-view";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { FollowButton } from "@/components/video/follow-button";
import { VideoTile } from "@/components/video/video-tile";
import { compact } from "@/lib/format";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import type { FeedPage, ProductDto, PublicBusiness } from "@/lib/types";
import { BusinessActions } from "@/components/business/business-actions";
import { LiveCard, type LiveCardData } from "@/components/live/live-card";
import { StoriesRail } from "@/components/stories/stories";
import { LoyaltyCard, type PublicLoyalty } from "@/components/loyalty/loyalty-card";
import { PassportSections, ReviewItem } from "@/components/passport/passport-sections";
import { AffiliateNotice } from "@/components/product/affiliate-notice";
import { getFlags } from "@/lib/i18n/server";
import type { PassportDto, ReviewDto } from "@/lib/x2-types";

async function load(slug: string) {
  try {
    return (await serverApi<{ business: PublicBusiness }>(`/businesses/${encodeURIComponent(slug)}`)).business;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await load((await params).slug);
  return { title: b.name, description: b.tagline ?? undefined };
}

const TABS = [
  { key: "videos", label: "Videos", soon: null },
  { key: "about", label: "About", soon: null },
  { key: "shop", label: "Shop", soon: null },
  { key: "competitions", label: "Competitions", soon: null },
  { key: "live", label: "Live", soon: null },
  { key: "reviews", label: "Reviews", soon: null },
] as const;

export default async function BusinessProfile({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string; cursor?: string; aff?: string }> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const b = await load(slug);
  const me = await getMe().catch(() => null);
  const tab = sp.tab === "about" ? "about" : sp.tab === "shop" ? "shop" : sp.tab === "competitions" ? "competitions" : sp.tab === "live" ? "live" : sp.tab === "reviews" ? "reviews" : "videos";
  const flags = await getFlags();
  const passport = tab === "about" && flags.business_passport ? await serverApi<PassportDto>(`/businesses/${b.slug}/passport`).catch(() => null) : null;
  const loyalty = tab === "about" && flags.loyalty && (!passport || passport.sections.loyalty)
    ? await serverApi<PublicLoyalty>(`/businesses/${b.id}/loyalty/public`).catch(() => null) : null;
  const reviews = tab === "reviews" && flags.reviews ? await serverApi<{ data: ReviewDto[]; nextBefore: string | null }>(`/businesses/${b.id}/reviews`) : null;
  const country = getCountry(b.country);
  const videos = tab === "videos"
    ? await serverApi<FeedPage>(`/businesses/${b.id}/videos?limit=24${sp.cursor ? `&cursor=${encodeURIComponent(sp.cursor)}` : ""}`)
    : null;
  const shop = tab === "shop" ? await serverApi<{ data: ProductDto[] }>(`/businesses/${b.id}/products`) : null;
  const lives = tab === "live" ? await serverApi<{ live: LiveCardData[]; upcoming: LiveCardData[]; past: LiveCardData[] }>(`/live?business=${b.id}`) : null;
  const comps = tab === "competitions" ? await serverApi<{ data: CompetitionCardData[] }>(`/competitions?status=all&business=${b.id}`) : null;

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      {!b.viewer.isMember && <TrackView url={`/api/v1/businesses/${b.id}/views`} />}
      <div className="relative h-44 overflow-hidden rounded-[2rem] sm:h-64">
        {b.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.coverUrl} alt="" className="size-full object-cover" />
        ) : (
          <div className="size-full bg-[radial-gradient(90%_120%_at_10%_0%,#c8ff3c33,transparent_55%),radial-gradient(70%_100%_at_100%_100%,#f7c54833,transparent_60%),linear-gradient(135deg,#161931,#0e1024)]" />
        )}
      </div>
      <div className="relative z-10 -mt-12 flex flex-col gap-5 px-2 sm:-mt-14 sm:flex-row sm:items-end sm:px-6">
        <Avatar name={b.name} src={b.logoUrl} size={112} square className="ring-4 ring-ink-950" />
        <div className="flex-1 pb-1">
          <h1 className="flex flex-wrap items-center gap-2 font-display text-3xl font-bold sm:text-4xl">{b.name} <VerificationBadge status={b.verificationStatus} compact /></h1>
          {b.tagline && <p className="mt-1 text-lg text-ink-300">{b.tagline}</p>}
          <p className="mt-2 text-sm text-ink-400">{compact(b.stats.videos)} videos · {compact(b.stats.likes)} likes
            {b.prizeReliability && <> · <span className="text-ink-200" title={`${b.prizeReliability.dueCases} prizes due in the last 180 days; ${b.prizeReliability.verifiedCompletions} delivered with carrier or winner confirmation`}>{b.prizeReliability.onTimeRate}% of prizes delivered on time</span></>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 pb-1">
          {b.viewer.isMember ? (
            <ButtonLink href={`/studio/${b.id}`} variant="secondary" icon={<Settings2 className="size-4" aria-hidden />}>Manage in Studio</ButtonLink>
          ) : (
            <>
              <FollowButton businessId={b.id} name={b.name} initialFollowing={b.viewer.following} initialFollowers={b.stats.followers} />
              <BusinessActions businessId={b.id} name={b.name} subscribed={!!b.viewer.subscribed} canMessage={b.viewer.canMessage !== false} conversationId={b.viewer.conversationId ?? null} />
            </>
          )}
        </div>
      </div>

      <StoriesRail signedIn={!!me} filterSlug={b.slug} className="mt-6" />

      <nav className="mt-8 flex gap-1 overflow-x-auto border-b border-white/10 [scrollbar-width:none]" aria-label="Business profile sections">
        {TABS.map((t) =>
          t.soon ? (
            <span key={t.key} aria-disabled="true" title={`Arrives in ${t.soon}`} className="flex shrink-0 cursor-not-allowed items-center gap-1.5 px-4 py-3 text-sm font-medium text-ink-500">
              {t.label}<span className="rounded bg-white/5 px-1.5 text-[10px] font-bold">{t.soon}</span>
            </span>
          ) : (
            <Link key={t.key} href={`/b/${b.slug}${t.key === "videos" ? "" : `?tab=${t.key}`}`} aria-current={tab === t.key ? "page" : undefined}
              className={clsx("-mb-px shrink-0 border-b-2 px-4 py-3 text-sm font-semibold", tab === t.key ? "border-volt-400 text-white" : "border-transparent text-ink-400 hover:text-white")}>
              {t.label}
            </Link>
          ),
        )}
      </nav>

      {tab === "videos" && videos && (
        <div className="mt-8">
          {videos.data.length === 0 ? (
            <EmptyState tone="dark" icon={<Clapperboard className="size-6" aria-hidden />} title="No videos yet"
              action={b.viewer.isMember ? <ButtonLink href={`/create?business=${b.id}`}>Post the first video</ButtonLink> : undefined}>
              {b.viewer.isMember ? "Videos you publish will appear here." : `${b.name} hasn't posted any videos yet. Follow to see them first.`}
            </EmptyState>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{videos.data.map((v) => <VideoTile key={v.id} video={v} showAuthor={false} />)}</div>
              {videos.nextCursor && (
                <div className="mt-8 text-center"><ButtonLink href={`/b/${b.slug}?cursor=${encodeURIComponent(videos.nextCursor)}`} variant="secondary">Older videos</ButtonLink></div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "shop" && shop && (
        <div className="mt-8">
          <AffiliateNotice code={sp.aff ?? null} businessId={b.id} businessName={b.name} />
          {shop.data.length === 0 ? (
            <EmptyState tone="dark" icon={<ShoppingBag className="size-6" aria-hidden />} title="No products yet"
              action={b.viewer.isMember ? <ButtonLink href={`/studio/${b.id}/products/new`}>Add a product</ButtonLink> : undefined}>
              {b.viewer.isMember ? "Products you publish appear here and can be tagged in your videos." : `${b.name} hasn't listed any products yet.`}
            </EmptyState>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{shop.data.map((p) => <ProductCard key={p.id} product={p} showBusiness={false} />)}</div>
          )}
        </div>
      )}

      {tab === "live" && lives && (
        <div className="mt-8">
          {lives.live.length + lives.upcoming.length + lives.past.length === 0 ? (
            <EmptyState tone="dark" icon={<Radio className="size-6" aria-hidden />} title="No live events yet"
              action={b.viewer.isMember ? <ButtonLink href={`/studio/${b.id}/live`}>Schedule a live event</ButtonLink> : undefined}>
              {b.viewer.isMember ? "Go live with cook-alongs, launches and Q&As." : `Tap “Get updates” to hear when ${b.name} goes live.`}
            </EmptyState>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{[...lives.live, ...lives.upcoming, ...lives.past].map((e) => <LiveCard key={e.id} e={e} />)}</div>
          )}
        </div>
      )}

      {tab === "competitions" && comps && (
        <div className="mt-8">
          {comps.data.length === 0 ? (
            <EmptyState tone="dark" icon={<Trophy className="size-6" aria-hidden />} title="No competitions yet"
              action={b.viewer.isMember ? <ButtonLink href={`/studio/${b.id}/competitions`}>Create a competition</ButtonLink> : undefined}>
              {b.viewer.isMember ? "Launch a challenge with ranked prizes and a reward for every eligible finisher." : `Follow ${b.name} to hear when they launch one.`}
            </EmptyState>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{comps.data.map((c) => <CompetitionCard key={c.id} c={c} />)}</div>
          )}
        </div>
      )}

      {tab === "reviews" && (
        <section className="mt-8 rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10" aria-labelledby="all-reviews">
          <h2 id="all-reviews" className="font-display text-lg font-semibold">Verified reviews</h2>
          <p className="mt-1 text-sm text-ink-300">Only customers with a completed booking or a used loyalty reward can review. Businesses can reply but can&apos;t remove reviews.</p>
          {!reviews ? <p className="mt-4 text-sm text-ink-300">Reviews aren&apos;t available yet.</p>
            : reviews.data.length === 0 ? <p className="mt-4 text-sm text-ink-300">No reviews yet.</p>
              : <ul className="divide-y divide-white/10">{reviews.data.map((r) => <ReviewItem key={r.id} r={r} signedIn={!!me} />)}</ul>}
        </section>
      )}

      {tab === "about" && (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-[1.6fr_1fr]">
          <div className="space-y-6">
          <section className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
            <h2 className="font-display text-lg font-semibold">About</h2>
            <p className="mt-3 leading-relaxed whitespace-pre-line text-ink-200">{b.description || `${b.name} hasn't added a description yet.`}</p>
          </section>
          {loyalty && <LoyaltyCard businessId={b.id} data={loyalty} signedIn={!!me} isTeam={b.viewer.isMember} />}
          {passport && <PassportSections p={passport} slug={b.slug} signedIn={!!me} />}
          </div>
          <aside className="space-y-4 rounded-3xl bg-white/[0.02] p-6 text-sm ring-1 ring-white/10">
            <VerificationBadge status={b.verificationStatus} />
            {b.verifications && b.verifications.length > 0 ? (
              <div>
                <h3 className="text-xs font-bold tracking-wide text-ink-400 uppercase">What VYBE checked</h3>
                <ul className="mt-2 space-y-3">
                  {b.verifications.map((v) => (
                    <li key={v.level} className="flex gap-2">
                      <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success-500" aria-hidden />
                      <span>
                        <span className="font-semibold text-white">{v.label}</span>
                        <span className="block text-[13px] leading-relaxed text-ink-300">{v.verifies}</span>
                        <span className="block text-[12px] text-ink-400">Not checked: {v.doesNotVerify}{v.expiresAt && <> · valid until {new Date(v.expiresAt).toLocaleDateString("en", { month: "short", year: "numeric" })}</>}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[12px] leading-relaxed text-ink-400">Verification isn&apos;t an endorsement of products or services.</p>
              </div>
            ) : (
              <p className="text-[13px] leading-relaxed text-ink-400">This business hasn&apos;t completed any verification checks yet.</p>
            )}
            <dl className="space-y-3 border-t border-white/10 pt-4 text-ink-200">
              {b.category && <div><dt className="sr-only">Category</dt><dd>{b.category.name}</dd></div>}
              <div className="flex items-center gap-2"><MapPin className="size-4 text-ink-400" aria-hidden /><dt className="sr-only">Country</dt><dd>{country?.name ?? b.country}</dd></div>
              {b.websiteUrl && (
                <div className="flex items-center gap-2"><Globe className="size-4 text-ink-400" aria-hidden /><dt className="sr-only">Website</dt>
                  <dd><a href={b.websiteUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-volt-400 hover:underline">{new URL(b.websiteUrl).hostname}</a></dd>
                </div>
              )}
              <div className="flex items-center gap-2"><CalendarDays className="size-4 text-ink-400" aria-hidden /><dt className="sr-only">Joined</dt>
                <dd>On VYBE since {new Date(b.createdAt).toLocaleDateString("en", { month: "long", year: "numeric" })}</dd>
              </div>
            </dl>
          </aside>
        </div>
      )}
    </div>
  );
}
