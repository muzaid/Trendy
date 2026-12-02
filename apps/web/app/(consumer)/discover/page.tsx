import { getCountry } from "@vybe/domain";
import clsx from "clsx";
import { ArrowRight, ChevronDown, Crown, Hash, Link2, Search, SearchX, TrendingUp, Trophy, Users, UsersRound, MapPin, Radar, Sparkles } from "lucide-react";
import { CompetitionCard } from "@/components/competition/competition-card";
import type { CompetitionCard as CompetitionCardData } from "@/lib/competition-types";
import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { VideoTile } from "@/components/video/video-tile";
import { compact } from "@/lib/format";
import { getMe, serverApi } from "@/lib/server";
import { StoriesRail } from "@/components/stories/stories";
import type { Category, FeedPage, ProductDto, VideoDto } from "@/lib/types";
import { ProductCard } from "@/components/product/product-card";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { CountryList, CountryName } from "@/components/i18n/country";

export const metadata: Metadata = { title: "Discover" };

interface BizResult { id: string; name: string; slug: string; tagline: string | null; logoUrl: string | null; country: string; verificationStatus: "unverified" | "pending" | "verified" | "rejected"; category: { slug: string; name: string } | null; followers: number }
interface SearchResult { query: string; videos: VideoDto[]; businesses: BizResult[]; products: ProductDto[]; hashtags: { tag: string; videos: number; likes: number }[] }

const TYPES = [
  { key: "all", label: "Top" },
  { key: "videos", label: "Videos" },
  { key: "products", label: "Products" },
  { key: "businesses", label: "Businesses" },
  { key: "hashtags", label: "Hashtags" },
] as const;

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; category?: string }> }) {
  const tr = await getTr();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const type = TYPES.some((t) => t.key === sp.type) ? sp.type! : "all";
  const category = sp.category && /^[a-z-]{2,40}$/.test(sp.category) ? sp.category : undefined;
  const { data: categories } = await serverApi<{ data: Category[] }>("/categories");
  const me = await getMe().catch(() => null);

  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: q || undefined, type, category, ...extra })) if (v) p.set(k, v);
    return `/discover?${p}`;
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <StoriesRail signedIn={!!me} className="mb-6" />
      <form action="/discover" role="search" className="relative">
        <label htmlFor="q" className="sr-only"><Tr>{"Search VYBE"}</Tr></label>
        <Search className="pointer-events-none absolute top-1/2 start-5 size-5 -translate-y-1/2 text-ink-400" aria-hidden />
        <input
          id="q" name="q" defaultValue={q} maxLength={80} autoComplete="off"
          placeholder={tr("Search businesses, videos and #hashtags")}
          className="h-14 w-full rounded-full bg-white/[0.04] pe-32 ps-13 text-[15px] ring-1 ring-white/10 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-volt-400"
        />
        {category && <input type="hidden" name="category" value={category} />}
        <button className="absolute top-2 end-2 h-10 rounded-full bg-volt-400 px-5 text-sm font-semibold text-ink-950 hover:bg-volt-300"><Tr>{"Search"}</Tr></button>
      </form>

      <div className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" aria-label={tr("Filter by category")}>
        <Link href={qs({ category: undefined })} className={clsx("shrink-0 rounded-full px-4 py-2 text-sm font-medium ring-1", !category ? "bg-white text-ink-950 ring-white" : "text-ink-200 ring-white/10 hover:ring-white/25")}><Tr>{"All"}</Tr></Link>
        {categories.map((c) => (
          <Link scroll={false} key={c.slug} href={qs({ category: c.slug })} aria-current={category === c.slug ? "true" : undefined}
            className={clsx("shrink-0 rounded-full px-4 py-2 text-sm font-medium ring-1", category === c.slug ? "bg-white text-ink-950 ring-white" : "text-ink-200 ring-white/10 hover:ring-white/25")}>
            <Tr><bdi>{c.name}</bdi></Tr>
          </Link>
        ))}
      </div>

      {q ? <Results q={q} type={type} category={category} qs={qs} /> : <Explore category={category} />}

      {/* Everything else lives here, so the page leads with one idea: post a video, win real prizes. */}
      <details className="group mt-12 rounded-3xl bg-white/[0.02] ring-1 ring-white/10">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-display text-lg font-semibold [&::-webkit-details-marker]:hidden"><Tr>{"More to explore"}</Tr><ChevronDown className="size-5 text-ink-400 transition group-open:rotate-180" aria-hidden />
        </summary>
        <nav aria-label={tr("More to explore")} className="flex flex-wrap gap-2 px-5 pb-5 text-sm">
          <Link href="/trends" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><Radar className="size-4 text-volt-400" aria-hidden /><Tr>{"Trend Radar"}</Tr></Link>
          <Link href="/local" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><MapPin className="size-4 text-volt-400" aria-hidden /><Tr>{"Near you"}</Tr></Link>
          <Link href="/creators" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><Sparkles className="size-4 text-volt-400" aria-hidden /><Tr>{"Creators"}</Tr></Link>
          <Link href="/chains" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><Link2 className="size-4 text-volt-400" aria-hidden /><Tr>{"Challenge Chains"}</Tr></Link>
          <Link href="/communities" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><UsersRound className="size-4 text-volt-400" aria-hidden /><Tr>{"Communities"}</Tr></Link>
          <Link href="/champions" className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-1.5 font-semibold ring-1 ring-white/10 hover:bg-white/10"><Crown className="size-4 text-gold-400" aria-hidden /><Tr>{"Champions"}</Tr></Link>
        </nav>
      </details>
    </div>
  );
}

async function Results({ q, type, category, qs }: { q: string; type: string; category?: string; qs: (e: Record<string, string | undefined>) => string }) {
  const tr = await getTr();
  const p = new URLSearchParams({ q, type, limit: "24", ...(category ? { category } : {}) });
  const res = await serverApi<SearchResult>(`/search?${p}`);
  const empty = !res.videos.length && !res.businesses.length && !res.hashtags.length && !res.products.length;
  return (
    <>
      <nav className="mt-8 flex gap-1 border-b border-white/10" aria-label={tr("Result type")}>
        {TYPES.map((t) => (
          <Link scroll={false} key={t.key} href={qs({ type: t.key })} aria-current={type === t.key ? "page" : undefined}
            className={clsx("-mb-px border-b-2 px-4 py-3 text-sm font-semibold", type === t.key ? "border-volt-400 text-white" : "border-transparent text-ink-400 hover:text-white")}>
            <Tr>{String(t.label ?? "")}</Tr>
          </Link>
        ))}
      </nav>
      {empty ? (
        <EmptyState tone="dark" className="mt-8" icon={<SearchX className="size-6" aria-hidden />} title={`No results for “${q}”`}><Tr>{"Try a shorter word, a #hashtag, or remove the category filter."}</Tr></EmptyState>
      ) : (
        <div className="mt-8 space-y-10">
          {res.hashtags.length > 0 && (
            <section aria-labelledby="h-tags">
              <h2 id="h-tags" className="mb-4 font-display text-lg font-semibold"><Tr>{"Hashtags"}</Tr></h2>
              <ul className="flex flex-wrap gap-2">{res.hashtags.map((h) => <HashtagChip key={h.tag} {...h} />)}</ul>
            </section>
          )}
          {res.products.length > 0 && (
            <section aria-labelledby="h-products">
              <h2 id="h-products" className="mb-4 font-display text-lg font-semibold"><Tr>{"Products"}</Tr></h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{(type === "all" ? res.products.slice(0, 4) : res.products).map((p) => <ProductCard key={p.id} product={p} />)}</div>
            </section>
          )}
          {res.businesses.length > 0 && <BusinessList items={res.businesses} />}
          {res.videos.length > 0 && (
            <section aria-labelledby="h-videos">
              <h2 id="h-videos" className="mb-4 font-display text-lg font-semibold"><Tr>{"Videos"}</Tr></h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{res.videos.map((v) => <VideoTile key={v.id} video={v} />)}</div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

async function Explore({ category }: { category?: string }) {
  const tr = await getTr();
  const [challenges, tags, trending, biz] = await Promise.all([
    serverApi<{ data: CompetitionCardData[] }>("/competitions?status=active").catch(() => ({ data: [] as CompetitionCardData[] })),
    serverApi<{ data: { tag: string; videos: number; likes: number }[] }>("/trends/hashtags"),
    serverApi<FeedPage>("/feed?tab=trending&limit=12"),
    serverApi<SearchResult>(`/search?type=businesses&limit=6${category ? `&category=${category}` : ""}`),
  ]);
  const videos = category ? trending.data.filter((v) => v.business?.category === category) : trending.data;
  return (
    <div className="mt-10 space-y-12">
      <section aria-labelledby="h-challenges" className="rounded-[2rem] bg-[radial-gradient(70%_120%_at_0%_0%,#c8ff3c1f,transparent_60%)] p-5 ring-1 ring-volt-400/20 sm:p-7">
        <p className="text-sm font-semibold text-volt-400"><Tr>{"Open challenges"}</Tr></p>
        <h2 id="h-challenges" className="mt-1 font-display text-2xl font-bold text-balance sm:text-3xl"><Tr>{"Post a video. Win real prizes from real businesses."}</Tr></h2>
        <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Pick a challenge, film your take, and every eligible entry gets a reward. Prizes are listed up front."}</Tr></p>
        {challenges.data.length > 0 ? (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{challenges.data.slice(0, 3).map((c) => <CompetitionCard key={c.id} c={c} />)}</div>
        ) : (
          <p className="mt-6 text-sm text-ink-400"><Tr>{"No challenges are open right now. Follow businesses to hear when the next one starts."}</Tr></p>
        )}
        <Link href="/competitions" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-volt-400 hover:underline"><Tr>{"See all challenges"}</Tr><ArrowRight className="size-4" aria-hidden /></Link>
      </section>
      <section aria-labelledby="h-tv">
        <h2 id="h-tv" className="mb-4 font-display text-xl font-semibold"><Tr>{"Trending videos"}</Tr></h2>
        {videos.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{videos.map((v) => <VideoTile key={v.id} video={v} />)}</div>
        ) : (
          <EmptyState tone="dark" icon={<TrendingUp className="size-6" aria-hidden />} title={tr("No trending videos in this category yet")} />
        )}
      </section>
      <section aria-labelledby="h-trend">
        <h2 id="h-trend" className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><TrendingUp className="size-5 text-volt-400" aria-hidden /><Tr>{"Trending hashtags"}</Tr></h2>
        {tags.data.length ? <ul className="flex flex-wrap gap-2">{tags.data.map((h) => <HashtagChip key={h.tag} {...h} />)}</ul> : <p className="text-sm text-ink-400"><Tr>{"No trends yet."}</Tr></p>}
        <p className="mt-3 text-xs text-ink-500"><Tr>{"Ranked by the number of public videos in the last 14 days. Editorial picks will be labelled separately."}</Tr></p>
      </section>
      {biz.businesses.length > 0 && <BusinessList items={biz.businesses} title={tr("Businesses to follow")} />}
    </div>
  );
}

function HashtagChip({ tag, videos }: { tag: string; videos: number }) {
  return (
    <li>
      <Link href={`/discover?q=${encodeURIComponent(`#${tag}`)}&type=videos`} className="flex items-center gap-2 rounded-full bg-white/[0.04] py-2 pe-4 ps-2 ring-1 ring-white/10 hover:ring-volt-400/50">
        <span className="grid size-7 place-items-center rounded-full bg-volt-400/15 text-volt-400"><Hash className="size-3.5" aria-hidden /></span>
        <span className="text-sm font-semibold">{tag}</span>
        <span className="text-xs text-ink-400">{compact(videos)}{" "}<Tr>{"video"}</Tr>{videos === 1 ? "" : "s"}</span>
      </Link>
    </li>
  );
}

function BusinessList({ items, title = "Businesses" }: { items: BizResult[]; title?: string }) {
  return (
    <section aria-labelledby="h-biz">
      <h2 id="h-biz" className="mb-4 font-display text-xl font-semibold"><Tr>{title}</Tr></h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((b) => (
          <li key={b.id} className="min-w-0">
            <Link href={`/b/${b.slug}`} className="flex items-center gap-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 transition hover:bg-white/[0.06]">
              <Avatar name={b.name} src={b.logoUrl} size={52} square />
              <div className="min-w-0">
                <p className="flex items-center gap-1 truncate font-semibold"><bdi>{b.name}</bdi><VerificationBadge status={b.verificationStatus} compact /></p>
                <p className="truncate text-sm text-ink-400">{b.tagline ?? <Tr>{b.category?.name}</Tr>}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-ink-400"><Users className="size-3.5" aria-hidden />{compact(b.followers)}{" "}<Tr>{"followers ·"}</Tr>{" "}<CountryName code={b.country} /></p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
