import { COUNTRIES } from "@vybe/domain";
import clsx from "clsx";
import { Radar, TrendingUp } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/feedback";
import { VideoTile } from "@/components/video/video-tile";
import { compact } from "@/lib/format";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { Category, VideoDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { CountryName } from "@/components/i18n/country";

export const metadata = { title: "Trend Radar" };

interface Trend {
  tag: string; views: number; growth: number | null; videos: VideoDto[]; sources: number; signals: string[];
  businesses: { name: string; slug: string }[]; competition: { id: string; title: string } | null;
}
const WINDOWS = [["24h", "24 hours"], ["7d", "7 days"], ["28d", "28 days"]] as const;

export default async function TrendsPage({ searchParams }: { searchParams: Promise<{ window?: string; country?: string; category?: string }> }) {
  const tr = await getTr();
  const sp = await searchParams;
  if (!(await getFlags()).trend_radar) notFound();
  const window = WINDOWS.some(([k]) => k === sp.window) ? sp.window! : "7d";
  const qs = new URLSearchParams({ window, ...(sp.country && { country: sp.country }), ...(sp.category && { category: sp.category }) });
  const [r, cats] = await Promise.all([
    serverApi<{ trends: Trend[]; withheld: { privacy: number; concentration: number }; note: string }>(`/trends?${qs}`),
    serverApi<{ data: Category[] }>("/categories"),
  ]);
  const link = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams({ window, ...(sp.country && { country: sp.country }), ...(sp.category && { category: sp.category }) });
    for (const [k, v] of Object.entries(patch)) v ? q.set(k, v) : q.delete(k);
    return `?${q}`;
  };
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Radar className="size-7 text-volt-400" aria-hidden /><Tr>{"Trend Radar"}</Tr></h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Topics rising on VYBE, with why."}</Tr>{" "}<Tr>{r.note}</Tr></p>
      <form className="mt-6 flex flex-wrap items-end gap-3" aria-label={tr("Filter trends")}>
        <nav className="flex gap-1" aria-label={tr("Time window")}>
          {WINDOWS.map(([k, label]) => (
            <Link scroll={false} key={k} href={link({ window: k })} aria-current={window === k ? "page" : undefined}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", window === k ? "bg-white text-ink-950" : "text-ink-300 ring-1 ring-white/15 hover:bg-white/10")}><Tr>{label}</Tr></Link>
          ))}
        </nav>
        <input type="hidden" name="window" value={window} />
        <label className="text-sm"><span className="sr-only"><Tr>{"Country"}</Tr></span>
          <select name="country" defaultValue={sp.country ?? ""} className="h-9 rounded-full bg-white/5 px-3 text-sm ring-1 ring-white/15">
            <option value="" className="bg-ink-900">{tr("Worldwide")}</option>
            {COUNTRIES.map((c) => <option key={c.code} value={c.code} className="bg-ink-900"><CountryName code={c.code} /></option>)}
          </select>
        </label>
        <label className="text-sm"><span className="sr-only"><Tr>{"Category"}</Tr></span>
          <select name="category" defaultValue={sp.category ?? ""} className="h-9 rounded-full bg-white/5 px-3 text-sm ring-1 ring-white/15">
            <option value="" className="bg-ink-900">{tr("All categories")}</option>
            {cats.data.map((c) => <option key={c.slug} value={c.slug} className="bg-ink-900"><Tr>{c.name}</Tr></option>)}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-full bg-volt-400 px-4 text-sm font-semibold text-ink-950"><Tr>{"Apply"}</Tr></button>
      </form>
      {r.trends.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<TrendingUp className="size-6" aria-hidden />} title={tr("Nothing trending here yet")}><Tr>{"Try a longer time window or all categories."}</Tr></EmptyState>
      ) : (
        <ol className="mt-8 space-y-6">
          {r.trends.map((t, i) => (
            <li key={t.tag} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-display text-2xl font-bold text-ink-400">{i + 1}</span>
                <Link href={`/discover?q=%23${encodeURIComponent(t.tag)}`} className="font-display text-2xl font-bold hover:underline">#{t.tag}</Link>
                <span className="text-sm text-ink-300">{compact(t.views)}{" "}<Tr>{"views"}</Tr>{t.growth !== null && <span className={t.growth >= 0 ? "text-volt-400" : "text-ink-300"}> · {t.growth >= 0 ? "+" : ""}{Math.round(t.growth * 100)}%</span>}</span>
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-300">{t.signals.map((s) => <li key={s}>• <Tr>{s}</Tr></li>)}</ul>
              {(t.businesses.length > 0 || t.competition) && (
                <p className="mt-2 text-sm text-ink-200">
                  {t.businesses.map((b, j) => <span key={b.slug}>{j ? ", " : ""}<Link href={`/b/${b.slug}`} className="underline-offset-2 hover:underline"><bdi>{b.name}</bdi></Link></span>)}
                  {t.competition && <>{" "}<Tr>{"· Competition:"}</Tr>{" "}<Link href={`/c/${t.competition.id}`} className="font-semibold text-volt-400 hover:underline"><bdi>{t.competition.title}</bdi></Link></>}
                </p>
              )}
              {t.videos.length > 0 && <div className="mt-4 grid grid-cols-3 gap-2 sm:max-w-md">{t.videos.map((v) => <VideoTile key={v.id} video={v} />)}</div>}
            </li>
          ))}
        </ol>
      )}
      {(r.withheld.privacy > 0 || r.withheld.concentration > 0) && (
        <p className="mt-6 text-xs text-ink-400"><Tr>{"Not shown:"}</Tr>{" "}{r.withheld.privacy}{" "}<Tr>{"topic"}</Tr>{r.withheld.privacy === 1 ? "" : "s"}{" "}<Tr>{"with too few people, and"}</Tr>{" "}{r.withheld.concentration}{" "}<Tr>{"driven mostly by a single account."}</Tr></p>
      )}
    </div>
  );
}
