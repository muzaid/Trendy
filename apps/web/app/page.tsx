import { COUNTRIES } from "@vybe/domain";
import {
  ArrowRight, BarChart3, BadgeCheck, Boxes, Clapperboard, Gift, Globe2, PackageCheck, Radio, ShieldCheck, Sparkles, Trophy, Users,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PhonePreview } from "@/components/marketing/phone-preview";
import { ButtonLink } from "@/components/ui/button";
import { LanguagePicker } from "@/components/i18n/language-settings";
import { getMe } from "@/lib/server";

export default async function Landing() {
  const me = await getMe().catch(() => null);

  return (
    <div className="relative overflow-hidden">
      <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)]" aria-hidden />

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <nav className="hidden items-center gap-8 text-sm text-ink-300 md:flex" aria-label="Primary">
          <a href="#businesses" className="hover:text-white">For businesses</a>
          <a href="#competitions" className="hover:text-white">Competitions</a>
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
        <section className="mx-auto grid grid-cols-1 max-w-7xl items-center gap-16 px-5 pt-10 pb-24 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:pt-16">
          <div className="animate-rise">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs font-semibold text-ink-200 ring-1 ring-white/10">
              <Sparkles className="size-3.5 text-volt-400" aria-hidden /> Video commerce · Competitions · Business Studio
            </p>
            <h1 className="mt-6 font-display text-[44px] leading-[1.02] font-extrabold text-balance sm:text-6xl lg:text-[76px]">
              Businesses go viral.
              <br />
              <span className="text-volt-400">Everyone who plays</span> gets rewarded.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-300">
              Publish short videos, showcase products and launch competitions with real prizes for 1st, 2nd and 3rd —
              plus a guaranteed reward for every eligible participant. Every prize is tracked until it&apos;s delivered.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href={me ? "/feed" : "/signup"} size="lg">
                {me ? "Open your feed" : "Create your free account"} <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
              <ButtonLink href="/studio" size="lg" variant="secondary">Open Business Studio</ButtonLink>
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-white/10 pt-8">
              {[["1st · 2nd · 3rd", "ranked prizes"], ["+1", "reward for every finisher"], ["100%", "prizes tracked to delivery"]].map(([k, v]) => (
                <div key={v}>
                  <dt className="font-display text-2xl font-bold text-white">{k}</dt>
                  <dd className="mt-1 text-[13px] text-ink-400">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="relative">
            <PhonePreview />
            <div className="surface-light absolute top-20 -start-4 hidden animate-float rounded-2xl bg-white p-3.5 text-ink-900 shadow-pop [--tilt:-4deg] sm:block lg:-start-10">
              <p className="text-[11px] font-semibold tracking-wide text-ink-500 uppercase">Prize status</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold"><PackageCheck className="size-4 text-success-500" aria-hidden /> Delivered · carrier-confirmed</p>
            </div>
            <div className="absolute end-0 bottom-24 hidden animate-float rounded-2xl bg-ink-800 p-3.5 shadow-pop ring-1 ring-white/10 [--tilt:3deg] [animation-delay:-3s] sm:block lg:-end-6">
              <p className="text-[11px] font-semibold tracking-wide text-ink-400 uppercase">Reward liability</p>
              <p className="mt-1 font-display text-lg font-bold">Fully reserved</p>
              <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-white/10"><div className="h-full w-full rounded-full bg-volt-400" /></div>
            </div>
          </div>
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
