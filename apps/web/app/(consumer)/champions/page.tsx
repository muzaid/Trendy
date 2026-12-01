import { COUNTRIES, ordinal } from "@vybe/domain";
import { BadgeCheck, Crown, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { ChampionsDto } from "@/lib/x4-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "VYBE Global Champions" };

export default async function ChampionsPage({ searchParams }: { searchParams: Promise<{ year?: string; country?: string }> }) {
  const tr = await getTr();
  if (!(await getFlags()).champions) notFound();
  const sp = await searchParams;
  const year = sp.year && /^\d{4}$/.test(sp.year) ? sp.year : "";
  const country = sp.country && /^[A-Z]{2}$/.test(sp.country) ? sp.country : "";
  const qs = new URLSearchParams({ ...(year && { year }), ...(country && { country }) }).toString();
  const d = await serverApi<ChampionsDto>(`/champions${qs ? `?${qs}` : ""}`);
  const thisYear = new Date().getFullYear();
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-4xl font-extrabold"><Crown className="size-8 text-gold-400" aria-hidden /><Tr>{"VYBE Global Champions"}</Tr></h1>
      <p className="mt-3 flex max-w-3xl items-start gap-2 text-ink-300"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink-400" aria-hidden />{d.rules}</p>

      <form className="mt-6 flex flex-wrap items-end gap-3" action="/champions">
        <label className="text-sm text-ink-300"><Tr>{"Year"}</Tr><select name="year" defaultValue={year} className="ms-2 h-10 rounded-full bg-white/5 px-3 text-ink-100 ring-1 ring-white/15">
            <option value="" className="text-ink-950">{tr("All time")}</option>
            {[thisYear, thisYear - 1].map((y) => <option key={y} value={y} className="text-ink-950">{y}</option>)}
          </select>
        </label>
        <label className="text-sm text-ink-300"><Tr>{"Country"}</Tr><select name="country" defaultValue={country} className="ms-2 h-10 rounded-full bg-white/5 px-3 text-ink-100 ring-1 ring-white/15">
            <option value="" className="text-ink-950">{tr("Worldwide")}</option>
            {COUNTRIES.map((c) => <option key={c.code} value={c.code} className="text-ink-950"><bdi>{c.name}</bdi></option>)}
          </select>
        </label>
        <button className="h-10 rounded-full bg-white px-4 text-sm font-semibold text-ink-950"><Tr>{"Show"}</Tr></button>
      </form>

      <section aria-labelledby="people" className="mt-10">
        <h2 id="people" className="font-display text-2xl font-bold"><Tr>{"Champions"}</Tr></h2>
        {d.champions.length === 0 ? <EmptyState tone="dark" className="mt-4" icon={<Crown className="size-6" aria-hidden />} title={tr("No champions here yet")}><Tr>{"Winners appear once their prize is delivered and they've agreed to be named."}</Tr></EmptyState> : (
          <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {d.champions.map((c, i) => (
              <li key={`${c.displayName}-${i}`} className="rounded-3xl bg-gradient-to-br from-gold-400/[0.08] to-transparent p-5 ring-1 ring-gold-500/25">
                <div className="flex items-center gap-3">
                  <Avatar name={c.displayName} src={c.avatarUrl} size={44} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold"><bdi>{c.displayName}</bdi>{c.handle && <span className="ms-1 font-normal text-ink-400">@{c.handle}</span>}</p>
                    <p className="text-xs font-bold text-gold-300"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi>{c.country ? ` · ${c.country}` : ""}</p>
                  </div>
                </div>
                <ul className="mt-4 space-y-1.5 text-sm">
                  {c.recent.map((w) => (
                    <li key={w.competition.id} className="text-ink-300">
                      {w.rank ? <><Tr>{ordinal(w.rank)}</Tr>{" · "}</> : ""}<Link href={`/c/${w.competition.id}`} className="text-ink-100 hover:underline"><bdi>{w.competition.title}</bdi></Link>{" "}<Tr>{"by"}</Tr>{" "}<Link href={`/b/${w.business.slug}`} className="hover:underline"><bdi>{w.business.name}</bdi></Link> · <LocalTime iso={w.at} style="date" />
                    </li>
                  ))}
                </ul>
                <Link href={`/support?new=competition&competition=${c.recent[0]!.competition.id}&title=${encodeURIComponent(c.recent[0]!.competition.title)}`} className="mt-3 inline-block text-xs text-ink-400 underline hover:text-white"><Tr>{"Report a correction"}</Tr></Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="biz" className="mt-12">
        <h2 id="biz" className="font-display text-2xl font-bold"><Tr>{"Recognised sponsors"}</Tr></h2>
        <p className="mt-1 text-sm text-ink-400"><Tr>{"Verified businesses holding the Reliable sponsor achievement: 3 or more prizes delivered in the last year, none late."}</Tr></p>
        {d.businesses.length === 0 ? <p className="mt-3 text-ink-300"><Tr>{"No businesses have earned this yet."}</Tr></p> : (
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {d.businesses.map((b) => (
              <li key={b.slug} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
                <Avatar name={b.name} src={b.logoUrl} size={40} square />
                <div><Link href={`/b/${b.slug}`} className="flex items-center gap-1 font-semibold hover:underline"><bdi>{b.name}</bdi><BadgeCheck className="size-4 text-info-500" aria-label={tr("Verified")} /></Link><p className="text-xs text-ink-400">{b.prizesDelivered}{" "}<Tr>{"prizes delivered"}</Tr></p></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
