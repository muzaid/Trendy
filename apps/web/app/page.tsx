import { COUNTRIES, getCountry } from "@vybe/domain";
import {
  ArrowRight, BarChart3, BadgeCheck, Boxes, Clapperboard, Gift, Globe2, Play, Radio, ShieldCheck, Sparkles, Trophy, Users, Video,
} from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { CompetitionCard } from "@/components/competition/competition-card";
import { Countdown } from "@/components/competition/countdown";
import { HeroClips } from "@/components/marketing/hero-clips";
import { PhonePreview } from "@/components/marketing/phone-preview";
import { ButtonLink } from "@/components/ui/button";
import { LanguagePicker } from "@/components/i18n/language-settings";
import { VideoTile } from "@/components/video/video-tile";
import type { CompetitionCard as Card } from "@/lib/competition-types";
import { getMe, serverApi } from "@/lib/server";
import type { FeedPage } from "@/lib/types";

/** Public lists for the showcase sections. A failure hides that section rather than breaking the page. */
async function publicList<T>(path: string): Promise<T[]> {
  try {
    return (await serverApi<{ data: T[] }>(path)).data;
  } catch {
    return [];
  }
}

const ORDINAL = ["1st", "2nd", "3rd"];

export default async function Landing() {
  const [me, active, upcoming, ended, trending] = await Promise.all([
    getMe().catch(() => null),
    publicList<Card>("/competitions?status=active"),
    publicList<Card>("/competitions?status=upcoming"),
    publicList<Card>("/competitions?status=ended"),
    publicList<FeedPage["data"][number]>("/feed?tab=trending&limit=12"),
  ]);

  // Hero: three videos, leading with a competition entry when there is one.
  const playable = trending.filter((v) => !v.isSponsored);
  const entry = playable.find((v) => v.competition);
  const heroVideos = [...(entry ? [entry] : []), ...playable.filter((v) => v !== entry)].slice(0, 3);
  const strip = playable.filter((v) => !heroVideos.includes(v)).slice(0, 6);
  const featured = active[0] ?? null;
  // Showcase (the featured one is already above): more that are open, then what's next, then finished ones with winners.
  // If that leaves fewer than three, the featured one fills the row rather than leaving a gap.
  const others = [...active.slice(1, 3), ...upcoming.slice(0, 2), ...ended.slice(0, 2)];
  const showcase = (others.length >= 3 || !featured ? others : [featured, ...others]).slice(0, 3);

  return (
    <div className="relative overflow-hidden">
      <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)]" aria-hidden />

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <nav className="hidden items-center gap-8 text-sm text-ink-300 md:flex" aria-label="Primary">
          <Link href="/feed" className="hover:text-white">Watch</Link>
          <Link href="/competitions" className="hover:text-white">Competitions</Link>
          <a href="#businesses" className="hover:text-white">For businesses</a>
          <a href="#trust" className="hover:text-white">Prize assurance</a>
          <a href="#global" className="hover:text-white">Global</a>
        </nav>
        <div className="flex items-center gap-2">
          {me ? (
            <ButtonLink href="/feed" size="sm">Open VYBE <ArrowRight className="size-4" aria-hidden /></ButtonLink>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost" size="sm" className="text-ink-100">Log in</ButtonLink>
              <ButtonLink href="/signup" size="sm">Get started</ButtonLink>
            </>
          )}
        </div>
      </header>

      <main id="main" className="relative z-10">
        {/* Hero */}
        <section className="mx-auto grid grid-cols-1 max-w-7xl items-center gap-12 px-5 pt-10 pb-12 sm:px-8 lg:grid-cols-[1fr_1fr] lg:gap-16 lg:pt-16">
          <div className="min-w-0 animate-rise">
            {active.length > 0 ? (
              <Link href="/competitions" className="inline-flex items-center gap-2 rounded-full bg-volt-400/10 px-3 py-1 text-xs font-semibold text-volt-300 ring-1 ring-volt-400/30 hover:bg-volt-400/15">
                <span className="size-2 animate-pulse rounded-full bg-volt-400" aria-hidden />
                {active.length} competition{active.length === 1 ? "" : "s"} open now
              </Link>
            ) : (
              <p className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs font-semibold text-ink-200 ring-1 ring-white/10">
                <Sparkles className="size-3.5 text-volt-400" aria-hidden /> Short videos · Competitions · Real prizes
              </p>
            )}
            <h1 className="mt-6 font-display text-[42px] leading-[1.04] font-extrabold text-balance sm:text-6xl lg:text-[60px] xl:text-[68px]">
              Watch short videos.
              <br />
              <span className="text-volt-400">Join a challenge.</span>
              <br />
              Win real prizes.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-300">
              Businesses post short videos and run competitions. Enter with a video of your own: the top three win prizes,
              and many competitions reward everyone whose entry is accepted. Every prize is tracked until it&apos;s delivered.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/competitions" size="lg" icon={<Trophy className="size-4" aria-hidden />}>Browse competitions</ButtonLink>
              <ButtonLink href="/feed" size="lg" variant="secondary" icon={<Play className="size-4" aria-hidden />}>Watch videos</ButtonLink>
            </div>
            <p className="mt-4 text-sm text-ink-400">
              {me ? (
                <>Signed in as {me.profile.displayName}.{" "}
                  {me.memberships.length > 0
                    ? <Link href="/studio" className="font-semibold text-ink-200 underline-offset-4 hover:underline">Open Business Studio</Link>
                    : <Link href="/feed" className="font-semibold text-ink-200 underline-offset-4 hover:underline">Open your feed</Link>}</>
              ) : (
                <>No account needed to watch. <Link href="/signup" className="font-semibold text-ink-200 underline-offset-4 hover:underline">Create a free account</Link> to enter.</>
              )}
            </p>
          </div>
          <div className="relative min-w-0">
            {heroVideos.length === 3 ? (
              <>
                <div className="absolute -inset-10 rounded-full bg-volt-400/10 blur-3xl" aria-hidden />
                <div className="relative"><HeroClips videos={heroVideos} /></div>
              </>
            ) : (
              <PhonePreview />
            )}
          </div>
        </section>

        {/* The competition that's open now */}
        {featured && <FeaturedCompetition c={featured} />}

        {/* Competitions */}
        {showcase.length > 0 && (
          <section id="competitions-now" aria-labelledby="competitions-now-title" className="mx-auto max-w-7xl scroll-mt-10 px-5 py-16 sm:px-8">
            <ShelfHeading id="competitions-now-title" eyebrow="Competitions" title="Enter with a video. The top three win prizes." href="/competitions" link="See all competitions" />
            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{showcase.map((c) => <CompetitionCard key={c.id} c={c} />)}</div>
          </section>
        )}

        {/* Trending videos */}
        {strip.length >= 3 && (
          <section aria-labelledby="trending-title" className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
            <ShelfHeading id="trending-title" eyebrow="Trending now" title="Videos from businesses and their fans" href="/feed?tab=trending" link="Open the feed" />
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{strip.map((v) => <VideoTile key={v.id} video={v} />)}</div>
          </section>
        )}

        {/* How it works */}
        <section aria-labelledby="how-title" className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
          <h2 id="how-title" className="text-sm font-semibold tracking-wide text-volt-400 uppercase">How it works</h2>
          <ol className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              { icon: <Play />, title: "Watch", body: "Short videos from businesses, with the products in them a tap away." },
              { icon: <Video />, title: "Enter a challenge", body: "Post a video with the competition's hashtag. The rules, prizes and who can enter are shown before you start." },
              { icon: <Gift />, title: "Get rewarded", body: "The top three win prizes, and many competitions reward every accepted entry. Prizes are tracked until they're delivered." },
            ].map((s, i) => (
              <li key={s.title} className="rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10">
                <span className="grid size-11 place-items-center rounded-2xl bg-volt-400/10 text-volt-400 [&>svg]:size-5" aria-hidden>{s.icon}</span>
                <p className="mt-4 font-display text-lg font-bold"><span className="text-ink-500">{i + 1}.</span> {s.title}</p>
                <p className="mt-1 leading-relaxed text-ink-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Pillars */}
        <section id="businesses" className="mx-auto max-w-7xl scroll-mt-10 px-5 py-20 sm:px-8">
          <SectionHeading eyebrow="One platform" title="Everything a business needs to be discovered — and remembered." />
          <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
            <Pillar icon={<Clapperboard />} title="Video-first commerce" body="Vertical videos, stories and live events with product cards, offers and campaign badges built in. Sponsored content is always clearly labelled." />
            <Pillar icon={<BarChart3 />} title="Business Studio" body="Content, catalog, campaigns, audience, inbox, analytics and team roles in one professional workspace — with every privileged action audited." />
            <Pillar icon={<Trophy />} accent title="Competitions that reward everyone" body="Ranked prizes plus a guaranteed participant reward with exact criteria, caps and inventory — validated before a campaign can launch." />
          </div>
        </section>

        {/* Competitions */}
        <section id="competitions" className="mx-auto max-w-7xl scroll-mt-10 px-5 py-20 sm:px-8">
          <div className="grid grid-cols-1 gap-12 rounded-[2rem] bg-gradient-to-br from-ink-800 to-ink-900 p-8 ring-1 ring-white/10 sm:p-12 lg:grid-cols-2">
            <div>
              <SectionHeading eyebrow="The VYBE difference" title="No vague promises. Rules, prizes and rewards you can see before you enter." align="left" />
              <ul className="mt-8 space-y-4 text-ink-200">
                {[
                  "Eligibility checked on the server — country, age and entry rules — and rechecked before any award.",
                  "1st, 2nd and 3rd prizes with value, quantity, delivery method, tax terms and claim window.",
                  "A first-class participation reward: exact completion criteria, cap and expiry shown up front.",
                  "Scoring is versioned and auditable, with tie-break rules published in advance.",
                ].map((t) => (
                  <li key={t} className="flex gap-3"><BadgeCheck className="mt-0.5 size-5 shrink-0 text-volt-400" aria-hidden /><span>{t}</span></li>
                ))}
              </ul>
            </div>
            <div className="grid content-center gap-3">
              {[
                { rank: "1st", prize: "Chef's table for four", meta: "AED 1,200 · experience · claim within 14 days" },
                { rank: "2nd", prize: "Private cooking class", meta: "AED 450 · experience · claim within 14 days" },
                { rank: "3rd", prize: "Signature spice hamper", meta: "AED 180 · tracked shipping in UAE" },
              ].map((p) => (
                <div key={p.rank} className="flex items-center gap-4 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gold-400 font-display text-sm font-extrabold text-ink-950">{p.rank}</span>
                  <div><p className="font-semibold">{p.prize}</p><p className="text-sm text-ink-400">{p.meta}</p></div>
                </div>
              ))}
              <div className="flex items-center gap-4 rounded-2xl bg-volt-400 p-4 text-ink-950">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-ink-950 text-volt-400"><Gift className="size-5" aria-hidden /></span>
                <div><p className="font-semibold">Every eligible finisher</p><p className="text-sm text-ink-800">Dessert voucher · cap 2,000 · fully reserved before launch</p></div>
              </div>
              <p className="text-center text-xs text-ink-500">Illustrative example</p>
            </div>
          </div>
        </section>

        {/* Trust */}
        <section id="trust" className="mx-auto max-w-7xl scroll-mt-10 px-5 py-20 sm:px-8">
          <SectionHeading eyebrow="Prize assurance" title="Every prize has a traceable life — from reservation to delivery." />
          <ol className="mt-12 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              ["Proposed", "Business declares prize terms and value"],
              ["Verified", "Inventory, funding or deposit checked by risk tier"],
              ["Reserved", "Locked for the campaign — can't be resold"],
              ["Awarded", "Winner notified privately with a secure claim"],
              ["In transit", "Tracked shipping, voucher or payout"],
              ["Delivered", "Confirmed by evidence — and by the winner"],
            ].map(([t, d], i) => (
              <li key={t} className="relative rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10">
                <span className="font-display text-sm font-bold text-volt-400">0{i + 1}</span>
                <p className="mt-2 font-display text-lg font-semibold">{t}</p>
                <p className="mt-1 text-sm leading-relaxed text-ink-400">{d}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
            <TrustNote icon={<ShieldCheck />} title="Evidence, not claims" body="Public statuses distinguish self-reported, provider-confirmed and platform-reviewed evidence." />
            <TrustNote icon={<Users />} title="Winners stay in control" body="Winners opt in to public listings. Addresses, legal names and payment details are never shown." />
            <TrustNote icon={<Radio />} title="Disputes stay open" body="A business can't close a disputed prize by itself — overdue cases escalate automatically." />
          </div>
        </section>

        {/* Global */}
        <section id="global" className="mx-auto max-w-7xl scroll-mt-10 px-5 py-20 sm:px-8">
          <div className="surface-light flex flex-col items-start justify-between gap-10 rounded-[2rem] bg-white p-8 text-ink-900 sm:p-12 lg:flex-row lg:items-center">
            <div className="max-w-xl">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink-500"><Globe2 className="size-4" aria-hidden /> Global by design, locally compliant</p>
              <h2 className="mt-3 font-display text-3xl font-bold text-balance sm:text-4xl">Country rules decide what&apos;s available — age limits, contest mechanics, product categories.</h2>
              <p className="mt-4 text-ink-500">Launch markets in development. Each market&apos;s rules are configuration, reviewed locally before launch.</p>
            </div>
            <ul className="flex max-w-md flex-wrap gap-2">
              {COUNTRIES.map((c) => (
                <li key={c.code} className="rounded-full bg-ink-50 px-3.5 py-1.5 text-sm font-medium ring-1 ring-ink-200">{c.name}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-5 pt-6 pb-24 text-center sm:px-8">
          <Boxes className="mx-auto size-8 text-volt-400" aria-hidden />
          <h2 className="mx-auto mt-4 max-w-2xl font-display text-4xl font-bold text-balance">Build a community, not just an audience.</h2>
          <div className="mt-8 flex justify-center gap-3">
            <ButtonLink href={me ? "/studio" : "/signup"} size="lg">{me ? "Open Business Studio" : "Get started"}</ButtonLink>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-ink-500 sm:flex-row sm:px-8">
          <Logo />
          <div className="flex flex-wrap items-center justify-center gap-4">
            <a href="/support" className="hover:text-ink-200">Help & support</a>
            <LanguagePicker />
            <p>Development preview · Fictional demo data</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FeaturedCompetition({ c }: { c: Card }) {
  const ranked = c.prizes.filter((p) => p.kind === "rank" && p.rank !== null).sort((a, b) => a.rank! - b.rank!).slice(0, 3);
  const countries = c.countries.length > 4 ? `${c.countries.length} countries` : c.countries.map((x) => getCountry(x)?.name ?? x).join(", ");
  return (
    <section aria-labelledby="featured-title" className="mx-auto max-w-7xl px-5 sm:px-8">
      <div className="grid grid-cols-1 items-center gap-5 rounded-3xl bg-white/[0.04] p-5 ring-1 ring-white/10 sm:p-6 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span className="hidden size-16 place-items-center rounded-2xl bg-gold-400 text-ink-950 lg:grid" aria-hidden><Trophy className="size-7" /></span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-600 px-2.5 py-0.5 text-xs font-bold text-white">
              <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden />Open now
            </span>
            <h2 id="featured-title" className="font-display text-xl font-bold">{c.title}</h2>
            <span className="text-sm text-ink-400">by {c.business.name}</span>
          </div>
          {ranked.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-100">
              {ranked.map((p) => (
                <li key={p.id}><span className="font-semibold text-gold-400">{ORDINAL[p.rank! - 1] ?? `#${p.rank}`}</span> {p.title}</li>
              ))}
            </ul>
          )}
          {c.reward && (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-volt-300">
              <Gift className="size-4 shrink-0" aria-hidden />Every accepted entry: {c.reward.title}
            </p>
          )}
          <p className="mt-2 text-xs text-ink-400">
            Ends in <Countdown to={c.endAt} compact /> · {c.entries} entr{c.entries === 1 ? "y" : "ies"} · {countries}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 lg:flex-col">
          <ButtonLink href={`/c/${c.id}#how`}>See how to enter</ButtonLink>
          <ButtonLink href={`/c/${c.id}`} variant="secondary">Rules and prizes</ButtonLink>
        </div>
      </div>
    </section>
  );
}

function ShelfHeading({ id, eyebrow, title, href, link }: { id: string; eyebrow: string; title: string; href: string; link: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold tracking-wide text-volt-400 uppercase">{eyebrow}</p>
        <h2 id={id} className="mt-2 font-display text-2xl font-bold text-balance sm:text-3xl">{title}</h2>
      </div>
      <Link href={href} className="flex items-center gap-1 text-sm font-semibold text-volt-300 hover:text-volt-200">{link}<ArrowRight className="size-4" aria-hidden /></Link>
    </div>
  );
}

function SectionHeading({ eyebrow, title, align = "center" }: { eyebrow: string; title: string; align?: "center" | "left" }) {
  return (
    <div className={align === "center" ? "mx-auto max-w-3xl text-center" : ""}>
      <p className="text-sm font-semibold tracking-wide text-volt-400 uppercase">{eyebrow}</p>
      <h2 className="mt-3 font-display text-3xl font-bold text-balance sm:text-[44px] sm:leading-[1.08]">{title}</h2>
    </div>
  );
}

function Pillar({ icon, title, body, accent }: { icon: React.ReactNode; title: string; body: string; accent?: boolean }) {
  return (
    <div className={`group rounded-3xl p-7 ring-1 transition-colors ${accent ? "bg-volt-400 text-ink-950 ring-volt-400" : "bg-white/[0.03] ring-white/10 hover:bg-white/[0.05]"}`}>
      <span className={`grid size-12 place-items-center rounded-2xl [&>svg]:size-6 ${accent ? "bg-ink-950 text-volt-400" : "bg-white/5 text-volt-400"}`}>{icon}</span>
      <h3 className="mt-6 font-display text-xl font-bold">{title}</h3>
      <p className={`mt-2 leading-relaxed ${accent ? "text-ink-800" : "text-ink-400"}`}>{body}</p>
    </div>
  );
}

function TrustNote({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-4 rounded-2xl p-5 ring-1 ring-white/10">
      <span className="text-volt-400 [&>svg]:size-6">{icon}</span>
      <div><p className="font-semibold">{title}</p><p className="mt-1 text-sm leading-relaxed text-ink-400">{body}</p></div>
    </div>
  );
}
