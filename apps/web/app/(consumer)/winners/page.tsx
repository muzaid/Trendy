import { BadgeCheck, Globe2, ShieldCheck, Trophy } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/feedback";
import type { WinnerCard, WinnerStats } from "@/lib/fulfillment-types";
import { serverApi } from "@/lib/server";
import { WinnerFilters } from "./filters";
import { WinnerGrid } from "./grid";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";
import { CountryName } from "@/components/i18n/country";

export const metadata: Metadata = { title: "Winners & Rewards Center", description: "Real winners of VYBE competitions, with delivery status verified by carriers and winners." };

type SP = { country?: string; region?: string; category?: string; period?: string; status?: string; rank?: string; q?: string };
const KEYS = ["country", "region", "category", "period", "status", "rank", "q"] as const;

export default async function WinnersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const tr = await getTr();
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const k of KEYS) if (sp[k]) qs.set(k, sp[k]!);
  const query = qs.toString();
  const [list, stats, countries, categories] = await Promise.all([
    serverApi<{ data: WinnerCard[]; nextCursor: string | null }>(`/winners${query ? `?${query}` : ""}`),
    serverApi<WinnerStats>(`/winners/stats${query ? `?${query}` : ""}`),
    serverApi<{ data: { code: string; name: string; regions: { id: string; name: string }[] }[] }>("/countries"),
    serverApi<{ data: { slug: string; name: string }[] }>("/categories"),
  ]);
  const scopeName = sp.region
    ? countries.data.flatMap((c) => c.regions).find((r) => r.id === sp.region)?.name
    : sp.country ? countries.data.find((c) => c.code === sp.country)?.name : null;
  const catName = sp.category ? categories.data.find((c) => c.slug === sp.category)?.name : null;
  const maxWeek = Math.max(1, ...stats.trend.map((t) => t.winners));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <p className="flex items-center gap-2 text-sm font-semibold text-gold-400"><Trophy className="size-4" aria-hidden /><Tr>{"Winners & Rewards Center"}</Tr></p>
      <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">
        <Tr>{scopeName || catName ? <><Tr>{"Winners"}</Tr>{" "}{catName && <><Tr>{"in"}</Tr>{" "}{catName} </>}{scopeName && <><Tr>{"from"}</Tr>{" "}{scopeName}</>}</> : "Real people. Real prizes. Tracked to the door."}</Tr>
      </h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Every listing comes from a finalised competition. “Verified” means a carrier or the winner confirmed delivery — a sponsor's own report is labelled as such. Winners appear only if they chose to."}</Tr></p>

      <section aria-label={tr("Totals")} className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-[repeat(3,minmax(0,1fr))_1.4fr]">
        <Stat icon={<Trophy className="size-5 text-gold-400" aria-hidden />} label={tr("Winners listed")} value={stats.winners} />
        <Stat icon={<BadgeCheck className="size-5 text-success-500" aria-hidden />} label={tr("Verified deliveries")} value={stats.verifiedDeliveries} />
        <Stat icon={<Globe2 className="size-5 text-info-500" aria-hidden />} label={tr("Countries")} value={stats.countries.length} />
        <div className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
          <p className="text-sm text-ink-400"><Tr>{"New winners per week"}</Tr></p>
          <div className="mt-3 flex h-16 items-end gap-1.5" role="img" aria-label={tr(`Weekly winners, last 8 weeks: ${stats.trend.map((t) => t.winners).join(", ")}`)}>
            {stats.trend.map((t, i) => (
              <div key={t.weekEnding} className="flex flex-1 flex-col items-center gap-1" title={tr(`Week ending ${t.weekEnding}: ${t.winners}`)}>
                <div className="w-full rounded-t-md" style={{ height: `${Math.max(4, (t.winners / maxWeek) * 52)}px`, background: i === stats.trend.length - 1 ? "#c8ff3c" : "rgb(161 167 195 / 0.45)" }} />
              </div>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-500"><Tr>{"This week:"}</Tr>{" "}<span className="font-semibold text-ink-200">{stats.trend.at(-1)?.winners ?? 0}</span></p>
        </div>
      </section>

      <WinnerFilters
        current={sp}
        countries={countries.data.map((c) => ({ code: c.code, name: c.name, regions: c.regions }))}
        categories={categories.data}
      />

      {stats.countries.length > 1 && !sp.country && (
        <section aria-labelledby="by-country" className="mt-6">
          <h2 id="by-country" className="text-sm font-semibold text-ink-400"><Tr>{"Winners by country"}</Tr></h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {stats.countries.map((c) => {
              const p = new URLSearchParams(query);
              p.set("country", c.code);
              p.delete("region");
              return <li key={c.code}><a href={`/winners?${p}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-3 py-1.5 text-sm ring-1 ring-white/10 hover:bg-white/10"><CountryName code={c.code} /><span className="font-semibold text-ink-200 tabular-nums">{c.winners}</span></a></li>;
            })}
          </ul>
        </section>
      )}

      {list.data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<ShieldCheck className="size-6" aria-hidden />} title={tr("No winners to show here yet")}><Tr>{"Try a wider area or a longer period. Winners who chose not to be listed never appear."}</Tr></EmptyState>
      ) : (
        <WinnerGrid key={query} initial={list.data} nextCursor={list.nextCursor} query={query} />
      )}
    </div>
  );
}

async function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  const loc = await getFormatLocale();
  return (
    <div className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
      <p className="flex items-center gap-2 text-sm text-ink-400">{icon}{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value.toLocaleString(loc)}</p>
    </div>
  );
}
