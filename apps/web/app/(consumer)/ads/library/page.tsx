import { AD_OBJECTIVE_LABEL, COUNTRIES, getCountry } from "@vybe/domain";
import { BadgeCheck, Megaphone, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { serverApi } from "@/lib/server";

export const metadata: Metadata = { title: "Ad library" };

interface LibAd {
  id: string; status: string; startAt: string; endAt: string; countries: string[]; minAge: number; objective: keyof typeof AD_OBJECTIVE_LABEL;
  advertiser: { name: string; slug: string; verified: boolean }; creative: { videoId: string; caption: string; posterUrl: string | null }; impressions: string;
}

export default async function AdLibraryPage({ searchParams }: { searchParams: Promise<{ country?: string; q?: string }> }) {
  const sp = await searchParams;
  const country = COUNTRIES.some((c) => c.code === sp.country) ? sp.country : undefined;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const qs = new URLSearchParams();
  if (country) qs.set("country", country);
  if (q) qs.set("q", q);
  const { data } = await serverApi<{ data: LibAd[] }>(`/ads/library${qs.size ? `?${qs}` : ""}`);
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <p className="flex items-center gap-2 text-sm font-semibold text-gold-400"><Megaphone className="size-4" aria-hidden />Transparency</p>
      <h1 className="mt-2 font-display text-3xl font-bold">Ad library</h1>
      <p className="mt-2 max-w-2xl text-ink-300">
        Every ad shown on VYBE in the last year: who paid for it, where it ran and who it targeted. Ads are only shown to adults (18+), only by verified businesses, and always labelled “Sponsored”.
        VYBE never targets ads using your messages or your exact location.
      </p>
      <form className="mt-6 flex flex-wrap gap-2" action="/ads/library">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Advertiser</span>
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input name="q" defaultValue={q} placeholder="Search advertisers" className="h-10 w-full rounded-full bg-white/[0.04] pe-4 ps-9 text-sm ring-1 ring-white/10" />
        </label>
        <select name="country" defaultValue={country ?? ""} aria-label="Country" className="h-10 rounded-full bg-white/[0.04] px-4 text-sm ring-1 ring-white/10">
          <option value="">All countries</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <button className="h-10 rounded-full bg-white/10 px-5 text-sm font-semibold hover:bg-white/15">Filter</button>
      </form>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Megaphone className="size-6" aria-hidden />} title="No ads match">Try another country or advertiser.</EmptyState>
      ) : (
        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {data.map((a) => (
            <li key={a.id} className="flex gap-4 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
              <Link href={`/v/${a.creative.videoId}`} aria-label={`Watch the ad video from ${a.advertiser.name}`} className="h-36 w-20 shrink-0 overflow-hidden rounded-xl bg-ink-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.creative.posterUrl && <img src={a.creative.posterUrl} alt="" className="size-full object-cover" />}
              </Link>
              <div className="min-w-0 text-sm">
                <Link href={`/b/${a.advertiser.slug}`} className="flex items-center gap-1 font-semibold hover:underline">{a.advertiser.name}{a.advertiser.verified && <BadgeCheck className="size-4 fill-volt-400 text-ink-950" aria-label="Verified business" />}</Link>
                <p className="mt-1 line-clamp-2 text-ink-300">{a.creative.caption}</p>
                <dl className="mt-2 space-y-0.5 text-xs text-ink-400">
                  <div><dt className="inline">Ran: </dt><dd className="inline"><LocalTime iso={a.startAt} style="date" /> – <LocalTime iso={a.endAt} style="date" /> {a.status === "active" ? "(running)" : ""}</dd></div>
                  <div><dt className="inline">Shown in: </dt><dd className="inline">{a.countries.map((c) => getCountry(c)?.name ?? c).join(", ")} · ages {a.minAge}+</dd></div>
                  <div><dt className="inline">Goal: </dt><dd className="inline">{AD_OBJECTIVE_LABEL[a.objective]}</dd></div>
                  <div><dt className="inline">Impressions: </dt><dd className="inline">{a.impressions}</dd></div>
                </dl>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
