import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyLink } from "@/components/ui/copy-link";
import { EmptyState } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import type { Category, VideoDto } from "@/lib/types";
import { pct, type ApplicationDto, type BriefDto, type CollabDto, type CreatorProfileDto, type CreatorStats, type OfferDto } from "@/lib/x3-types";
import { ApplyButton, JoinOffer, ProfileForm } from "./tools";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Creator hub" };

const TABS = [["profile", "Profile"], ["briefs", "Open briefs"], ["work", "Collaborations"], ["affiliate", "Affiliate"]] as const;

export default async function CreatorHub({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const { tab: t } = await searchParams;
  const tab = TABS.some(([k]) => k === t) ? t! : "profile";
  const me = await requireMe("/me/creator");
  const flags = await getFlags();
  if (!flags.creators) notFound();
  const { profile, stats } = await serverApi<{ profile: CreatorProfileDto | null; stats: CreatorStats }>("/me/creator");
  const [cats, vids] = tab === "profile" ? await Promise.all([serverApi<{ data: Category[] }>("/categories"), serverApi<{ data: (VideoDto & { status: string })[] }>("/me/videos")]) : [null, null];
  const briefs = tab === "briefs" && profile ? await serverApi<{ data: BriefDto[] }>("/briefs") : null;
  const apps = tab === "briefs" && profile ? await serverApi<{ data: ApplicationDto[] }>("/me/applications") : null;
  const collabs = tab === "work" ? await serverApi<{ data: CollabDto[] }>("/me/collaborations") : null;
  const offers = tab === "affiliate" && flags.affiliates && profile ? await serverApi<{ data: OfferDto[]; disclosure: string }>("/affiliate-offers") : null;
  const myLinks = tab === "affiliate" && flags.affiliates ? await serverApi<{ data: { id: string; code: string; status: string; clicks: number; sales: number; shareUrl: string; offer: { title: string; commissionBps: number }; business: { name: string } }[] }>("/me/affiliates") : null;

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Creator hub"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Work with businesses on VYBE: apply to briefs, run collaborations and share affiliate codes."}</Tr>{" "}{flags.earnings && <Link href="/me/earnings" className="underline"><Tr>{"See your earnings"}</Tr></Link>}</p>
      <nav className="mt-6 flex flex-wrap gap-1" aria-label={tr("Creator hub")}>
        {TABS.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?tab=${k}`} aria-current={tab === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", tab === k ? "bg-white text-ink-950" : "text-ink-300 hover:bg-white/10")}><Tr>{label}</Tr></Link>
        ))}
      </nav>

      {tab === "profile" && (
        <div className="mt-6">
          <p className="mb-4 text-sm text-ink-300"><Tr>{"Last 90 days:"}</Tr>{" "}{stats.views90d.toLocaleString(loc)}{" "}<Tr>{"views ·"}</Tr>{" "}{stats.likes90d.toLocaleString(loc)}{" "}<Tr>{"likes ·"}</Tr>{" "}{stats.videos}{" "}<Tr>{"videos."}</Tr>{" "}<Tr>{profile?.shareAudienceMetrics ? "Businesses can see these numbers." : "Only you see these unless you choose to share them."}</Tr></p>
          <ProfileForm profile={profile} categories={cats!.data.filter((c) => !c.restricted)} videos={vids!.data.filter((v) => v.status === "published" && v.visibility === "public")} country={me.country} />
        </div>
      )}

      {tab !== "profile" && !profile && <EmptyState tone="dark" className="mt-6" title={tr("Set up your creator profile first")}><Tr>{"Businesses see your profile when you apply."}</Tr>{" "}<Link href="?tab=profile" className="underline"><Tr>{"Create it"}</Tr></Link>.</EmptyState>}

      {tab === "briefs" && briefs && (
        <div className="mt-6 space-y-4">
          {apps && apps.data.length > 0 && (
            <section aria-labelledby="my-apps" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <h2 id="my-apps" className="font-semibold"><Tr>{"Your applications"}</Tr></h2>
              <ul className="mt-2 space-y-1 text-sm">{apps.data.map((a) => <li key={a.id}><bdi><Tr>{String(a.title ?? "")}</Tr></bdi> · {a.business} · <span className="text-ink-300">{a.status}</span></li>)}</ul>
            </section>
          )}
          {briefs.data.length === 0 ? <EmptyState tone="dark" title={tr("No open briefs for you right now")}><Tr>{"Check back soon — businesses post new briefs regularly."}</Tr></EmptyState> : briefs.data.map((b) => (
            <article key={b.id} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby={`b-${b.id}`}>
              <p className="text-sm text-ink-300"><Link href={`/b/${b.business!.slug}`} className="underline-offset-2 hover:underline">{b.business!.name}</Link><Tr>{b.business!.verified && " · verified"}</Tr>{" "}<Tr>{"· apply by"}</Tr>{" "}{new Date(b.applyBy).toLocaleDateString(loc, { day: "numeric", month: "short" })}</p>
              <h2 id={`b-${b.id}`} className="mt-1 font-display text-xl font-semibold"><bdi><Tr>{String(b.title ?? "")}</Tr></bdi></h2>
              <p className="mt-2 text-sm text-ink-200"><bdi>{b.description}</bdi></p>
              <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                <div><dt className="text-ink-400"><Tr>{"Fee"}</Tr></dt><dd>{formatMoney(b.feeMinMinor, b.currency)} – {formatMoney(b.feeMaxMinor, b.currency)}</dd></div>
                <div><dt className="text-ink-400"><Tr>{"Deliverables"}</Tr></dt><dd>{b.deliverables}</dd></div>
                <div><dt className="text-ink-400"><Tr>{"Usage rights"}</Tr></dt><dd>{b.usageRights}</dd></div>
              </dl>
              <div className="mt-4">{b.myApplication ? <p className="text-sm text-volt-400"><Tr>{"You applied ("}</Tr>{b.myApplication}).</p> : <ApplyButton brief={b} />}</div>
            </article>
          ))}
        </div>
      )}

      {tab === "work" && collabs && (
        collabs.data.length === 0 ? <EmptyState tone="dark" className="mt-6" title={tr("No collaborations yet")}><Tr>{"When a business invites you or accepts your application, it shows up here."}</Tr></EmptyState> : (
          <ul className="mt-6 space-y-2">
            {collabs.data.map((c) => (
              <li key={c.id}><Link href={`/me/collaborations/${c.id}`} className="flex items-center gap-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 hover:bg-white/[0.06]">
                <span className="min-w-0 flex-1"><span className="block font-semibold"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></span><span className="text-sm text-ink-300"><bdi>{c.business.name}</bdi> · {formatMoney(c.feeMinor, c.currency)}{" "}<Tr>{"· due"}</Tr>{" "}{new Date(c.dueAt).toLocaleDateString(loc, { day: "numeric", month: "short" })}</span></span>
                <span className={clsx("rounded-full px-2.5 py-0.5 text-xs font-semibold", c.status === "invited" ? "bg-gold-400 text-ink-950" : c.status === "active" ? "bg-volt-400 text-ink-950" : "bg-white/10 text-ink-200")}>{c.statusLabel}</span>
              </Link></li>
            ))}
          </ul>
        )
      )}

      {tab === "affiliate" && (
        <div className="mt-6 space-y-6">
          {offers && <p className="rounded-2xl bg-gold-400/10 p-4 text-sm ring-1 ring-gold-400/30">{offers.disclosure}</p>}
          {myLinks && myLinks.data.length > 0 && (
            <section aria-labelledby="codes" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <h2 id="codes" className="font-semibold"><Tr>{"Your codes"}</Tr></h2>
              <ul className="mt-3 divide-y divide-white/10 text-sm">
                {myLinks.data.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                    <span className="font-mono font-semibold">{l.code}</span>
                    <span className="text-ink-300"><bdi>{l.business.name}</bdi> · {pct(l.offer.commissionBps)}</span>
                    <span className="text-ink-300"><Tr>{l.status === "approved" ? `${l.clicks} clicks · ${l.sales} sales` : l.status === "pending" ? "Waiting for approval" : l.status}</Tr></span>
                    {l.status === "approved" && <CopyLink path={`/r/${l.code}`} label={`Copy link for ${l.code}`} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {offers && offers.data.map((o) => (
            <article key={o.id} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <p className="text-sm text-ink-300">{o.business!.name}</p>
              <h2 className="mt-1 font-display text-lg font-semibold"><bdi><Tr>{String(o.title ?? "")}</Tr></bdi> · {pct(o.commissionBps)}</h2>
              {o.description && <p className="mt-1 text-sm text-ink-200"><bdi>{o.description}</bdi></p>}
              <p className="mt-2 text-xs text-ink-400"><Tr>{"Sales within"}</Tr>{" "}{o.attributionDays}{" "}<Tr>{"days of a click count. Commission is confirmed after"}</Tr>{" "}{o.holdDays}{" "}<Tr>{"days (returns window)."}</Tr></p>
              <details className="mt-2 text-sm"><summary className="cursor-pointer text-ink-300"><Tr>{"Terms"}</Tr></summary><p className="mt-1 text-ink-200"><bdi>{o.terms}</bdi></p></details>
              <div className="mt-3">{o.myLink ? <p className="text-sm text-volt-400"><Tr>{"Joined — code"}</Tr>{" "}{o.myLink.code} ({o.myLink.status})</p> : <JoinOffer offerId={o.id} />}</div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
