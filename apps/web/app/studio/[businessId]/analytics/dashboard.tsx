"use client";

import { getCountry } from "@vybe/domain";
import clsx from "clsx";
import { ArrowDownRight, ArrowUpRight, Download, Info, Minus, Table2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import { LineChart, Sparkline } from "@/components/charts/line-chart";
import { Panel } from "@/components/studio/page-header";
import { compact } from "@/lib/format";
import { PLATFORMS } from "@/lib/share-platforms";
import type { Analytics, AnalyticsDay } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useCountryName } from "@/components/i18n/provider";
import { useFormatLocale } from "@/components/i18n/provider";
import { fill } from "@/lib/i18n";

const ACCENT = "#2a78d6"; // validated reference blue
const CONTEXT = "#a1a7c3"; // de-emphasis (previous period)

type MetricKey = "views" | "profileViews" | "productViews" | "outboundClicks";
const METRICS: { key: MetricKey; label: string; help: string }[] = [
  { key: "views", label: "Video views", help: "Qualified views (≥2s watched)" },
  { key: "profileViews", label: "Profile views", help: "Visits to your public profile" },
  { key: "productViews", label: "Product views", help: "Product page views" },
  { key: "outboundClicks", label: "Checkout clicks", help: "Taps on “Buy on merchant site”" },
];

const dayLabel = (iso: string, loc: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(loc, { month: "short", day: "numeric", timeZone: "UTC" });

function Delta({ value, goodWhenUp = true }: { value: number | null | undefined; goodWhenUp?: boolean }) {
  if (value === null || value === undefined) return <span className="text-xs text-ink-400"><Tr>{"No prior data"}</Tr></span>;
  if (value === 0) return <span className="flex items-center gap-0.5 text-xs font-semibold text-ink-500"><Minus className="size-3.5" aria-hidden />0%</span>;
  const up = value > 0;
  const good = up === goodWhenUp;
  return (
    <span className={clsx("flex items-center gap-0.5 text-xs font-semibold", good ? "text-[#006300]" : "text-danger-500")}>
      {up ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
      {up ? "+" : ""}{value}%<span className="sr-only">{" "}<Tr>{"vs previous period"}</Tr></span>
    </span>
  );
}

export function AnalyticsDashboard({ businessId, data }: { businessId: string; data: Analytics }) {
  const tr = useTr();
  const countryLabel = useCountryName();
  const loc = useFormatLocale();
  const [metric, setMetric] = useState<MetricKey>("views");
  const [table, setTable] = useState(false);
  const days = data.range.days;
  const labels = data.series.map((d) => d.day);
  // Previous period aligned day-by-day (same length) for the context line.
  const prevValues = (k: keyof AnalyticsDay) => {
    const total = data.previous[k as keyof typeof data.previous] as number;
    return data.series.map(() => Math.round(total / data.series.length));
  };
  const avgWatchS = data.totals.views ? data.totals.watchMs / data.totals.views / 1000 : 0;
  const completion = data.totals.views ? Math.round((data.totals.completions / data.totals.views) * 100) : 0;
  const ctr = data.totals.productViews ? Math.round((data.totals.outboundClicks / data.totals.productViews) * 1000) / 10 : 0;
  const m = METRICS.find((x) => x.key === metric)!;

  const tiles: { label: string; value: string; delta?: number | null; spark?: number[]; hint?: string }[] = [
    { label: "Video views", value: compact(data.totals.views), delta: data.deltas.views, spark: data.series.map((d) => d.views) },
    { label: "Profile views", value: compact(data.totals.profileViews), delta: data.deltas.profileViews, spark: data.series.map((d) => d.profileViews) },
    { label: "Product views", value: compact(data.totals.productViews), delta: data.deltas.productViews, spark: data.series.map((d) => d.productViews) },
    { label: "Checkout clicks", value: compact(data.totals.outboundClicks), delta: data.deltas.outboundClicks, spark: data.series.map((d) => d.outboundClicks) },
    { label: "Net new followers", value: `${data.totals.netFollows >= 0 ? "+" : ""}${compact(data.totals.netFollows)}`, hint: `${compact(data.totals.followers)} total followers` },
    { label: "Avg. watch time", value: `${avgWatchS.toFixed(1)}s`, hint: `${completion}% watched to the end` },
  ];

  return (
    <div className="space-y-6">
      {/* filter row: date range first, scopes everything below */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex rounded-full bg-white p-1 shadow-card ring-1 ring-ink-100" aria-label={tr("Date range")}>
          {[7, 28, 90].map((d) => (
            <Link scroll={false} key={d} href={`/studio/${businessId}/analytics?days=${d}`} aria-current={d === days ? "page" : undefined}
              className={clsx("rounded-full px-4 py-1.5 text-sm font-semibold", d === days ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-50")}><Tr>{"Last"}</Tr>{" "}{d}{" "}<Tr>{"days"}</Tr></Link>
          ))}
        </nav>
        <a href={`/api/v1/businesses/${businessId}/analytics/export?days=${days}`} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-ink-800 ring-1 ring-ink-200 hover:bg-ink-50" download>
          <Download className="size-4" aria-hidden />{" "}<Tr>{"Export CSV"}</Tr></a>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="flex items-end justify-between gap-4 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-100">
            <div>
              <p className="text-sm text-ink-500"><Tr>{String(t.label ?? "")}</Tr></p>
              <p className="mt-1 text-3xl font-semibold text-ink-950">{t.value}</p>
              <div className="mt-1.5">{t.hint ? <span className="text-xs text-ink-500"><Tr>{t.hint}</Tr></span> : <Delta value={t.delta} />}</div>
            </div>
            {t.spark && <Sparkline values={t.spark} color={ACCENT} />}
          </div>
        ))}
      </div>
      <p className="-mt-2 text-xs text-ink-400"><Tr>{"Changes compare the last"}</Tr>{" "}{days}{" "}<Tr>{"days with the"}</Tr>{" "}{days}{" "}<Tr>{"days before ("}</Tr>{dayLabel(data.range.previousFrom, loc)} – {dayLabel(data.range.previousTo, loc)}).</p>

      {/* trend */}
      <Panel>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1" role="tablist" aria-label={tr("Metric")}>
            {METRICS.map((x) => (
              <button key={x.key} role="tab" aria-selected={metric === x.key} onClick={() => setMetric(x.key)}
                className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", metric === x.key ? "bg-ink-900 text-white" : "text-ink-600 hover:bg-ink-50")}>
                <Tr>{String(x.label ?? "")}</Tr>
              </button>
            ))}
          </div>
          <button onClick={() => setTable((t) => !t)} aria-pressed={table} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-600 hover:bg-ink-50">
            <Table2 className="size-4" aria-hidden /><Tr>{table ? "Show chart" : "View as table"}</Tr>
          </button>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-5 text-xs text-ink-600" aria-label={tr("Legend")}>
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 rounded-full" style={{ background: ACCENT }} aria-hidden /><Tr>{String(m.label ?? "")}</Tr>{" "}<Tr>{"· last"}</Tr>{" "}{days}{" "}<Tr>{"days"}</Tr></span>
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 rounded-full" style={{ background: CONTEXT }} aria-hidden /><Tr>{"Previous period daily average"}</Tr></span>
        </div>
        {table ? (
          <div className="max-h-[320px] overflow-auto">
            <table className="w-full text-start text-sm">
              <thead className="sticky top-0 bg-white text-xs text-ink-500 uppercase"><tr><th scope="col" className="py-2"><Tr>{"Day"}</Tr></th><th scope="col" className="py-2 text-end"><Tr>{String(m.label ?? "")}</Tr></th><th scope="col" className="py-2 text-end"><Tr>{"Profile"}</Tr></th><th scope="col" className="py-2 text-end"><Tr>{"Products"}</Tr></th><th scope="col" className="py-2 text-end"><Tr>{"Clicks"}</Tr></th></tr></thead>
              <tbody className="divide-y divide-ink-100 tabular-nums">
                {[...data.series].reverse().map((d) => (
                  <tr key={d.day}><td className="py-1.5 text-ink-700">{dayLabel(d.day, loc)}</td><td className="py-1.5 text-end font-semibold">{d[metric].toLocaleString("en")}</td><td className="py-1.5 text-end text-ink-600">{d.profileViews}</td><td className="py-1.5 text-end text-ink-600">{d.productViews}</td><td className="py-1.5 text-end text-ink-600">{d.outboundClicks}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <LineChart
            ariaLabel={fill(tr("{metric} per day over the last {n} days. Use left and right arrow keys to read daily values."), { metric: tr(m.label), n: days })}
            labels={labels}
            formatLabel={(l) => dayLabel(l, loc)}
            series={[
              { key: "prev", label: "Prev. period avg", color: CONTEXT, values: prevValues(metric) },
              { key: metric, label: m.label, color: ACCENT, values: data.series.map((d) => d[metric]), primary: true },
            ]}
          />
        )}
        <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-400"><Info className="size-3.5" aria-hidden />{m.help}. {data.definitions.dataDelay}</p>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title={tr("Top videos")}>
          {data.topVideos.length === 0 ? <p className="text-sm text-ink-500"><Tr>{"No published videos yet."}</Tr></p> : (
            <ol className="divide-y divide-ink-100">
              {data.topVideos.map((v, i) => (
                <li key={v.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="w-4 text-sm font-semibold text-ink-400">{i + 1}</span>
                  <Link href={`/v/${v.id}`} aria-label={tr(`Open video: ${v.caption || tr("Untitled video")}`)} className="block h-14 w-9 shrink-0 overflow-hidden rounded-md bg-ink-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {v.posterUrl && <img src={v.posterUrl} alt="" className="size-full object-cover" />}
                  </Link>
                  <p className="line-clamp-2 min-w-0 flex-1 text-sm text-ink-800"><Tr>{v.caption || "Untitled video"}</Tr></p>
                  <div className="shrink-0 text-end">
                    <p className="text-sm font-semibold text-ink-950 tabular-nums">{compact(v.views)}{" "}<Tr>{"views"}</Tr></p>
                    <p className="text-xs text-ink-500">{v.completionRate ?? 0}<Tr>{"% completion"}</Tr></p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel title={tr("Top products")} action={<span className="text-xs text-ink-500">{ctr}<Tr>{"% checkout click-through"}</Tr></span>}>
          {data.topProducts.length === 0 ? <p className="text-sm text-ink-500"><Tr>{"No active products yet."}</Tr></p> : (
            <ol className="divide-y divide-ink-100">
              {data.topProducts.map((p, i) => (
                <li key={p.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="w-4 text-sm font-semibold text-ink-400">{i + 1}</span>
                  <Link href={`/p/${p.id}`} aria-label={`Open product: ${p.title}`} className="block size-11 shrink-0 overflow-hidden rounded-lg bg-ink-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.imageUrl && <img src={p.imageUrl} alt="" className="size-full object-cover" />}
                  </Link>
                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink-800"><Tr>{String(p.title ?? "")}</Tr></p>
                  <div className="shrink-0 text-end">
                    <p className="text-sm font-semibold text-ink-950 tabular-nums">{compact(p.views)}{" "}<Tr>{"views"}</Tr></p>
                    <p className="text-xs text-ink-500">{compact(p.clicks)}{" "}<Tr>{"clicks ·"}</Tr>{" "}{p.clickThroughRate ?? 0}%</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <Panel title={tr("Where your videos were shared")}>
        {!data.sharesByChannel?.length ? (
          <p className="text-sm text-ink-500"><Tr>{"When people share your videos from VYBE, you'll see which apps they shared to here. Use"}</Tr>{" "}<strong><Tr>{"Share kit"}</Tr></strong>{" "}<Tr>{"on any video in Content to post it everywhere at once."}</Tr></p>
        ) : (
          <BarList
            label={tr("Shares by platform")}
            items={data.sharesByChannel.map((s) => ({ key: s.channel, name: PLATFORMS.find((p) => p.id === s.channel)?.name ?? (s.channel === "other" ? "Other" : s.channel), value: s.shares }))}
            color={ACCENT}
          />
        )}
      </Panel>

      <Panel title={tr("Where your followers are")}>
        {data.audience.countries.length === 0 ? (
          <p className="text-sm text-ink-500"><Tr>{"Country breakdowns appear once at least"}</Tr>{" "}{data.audience.minCohort}{" "}<Tr>{"followers share a country, to protect follower privacy. You have"}</Tr>{" "}{data.audience.followers}{" "}<Tr>{"follower"}</Tr>{data.audience.followers === 1 ? "" : "s"}.
          </p>
        ) : (
          <>
            <BarList
              label={tr("Followers by country")}
              items={data.audience.countries.map((c) => ({ key: c.country, name: countryLabel(c.country), value: c.followers, hint: `${Math.round((c.followers / data.audience.followers) * 100)}%` }))}
              color={ACCENT}
            />
            {data.audience.withheldFollowers > 0 && (
              <p className="mt-4 text-xs text-ink-500">{data.audience.withheldFollowers}{" "}<Tr>{"followers are in countries with fewer than"}</Tr>{" "}{data.audience.minCohort}{" "}<Tr>{"followers and aren't broken out, to protect their privacy."}</Tr></p>
            )}
          </>
        )}
      </Panel>
      <p className="text-xs text-ink-400"><Tr>{"Demo data: the development seed includes synthetic profile, product and view metrics."}</Tr>{" "}{data.definitions.outboundClicks}</p>
    </div>
  );
}
