import { CITIES, COUNTRIES, getCity, LOCAL_RADII_KM } from "@vybe/domain";
import { MapPin, Radio, Trophy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/product/product-card";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { VideoTile } from "@/components/video/video-tile";
import { getFlags } from "@/lib/i18n/server";
import { getMe, serverApi } from "@/lib/server";
import type { ProductDto, VideoDto } from "@/lib/types";
import { NearMe } from "./near-me";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Near you" };

interface LocalData {
  city: { id: string; name: string }; area: { id: string; name: string; km: number }[];
  businesses: { id: string; name: string; slug: string; logoUrl: string | null; tagline: string | null; category: string | null; verificationStatus: "unverified" | "pending" | "verified" | "rejected"; city: string | null; km: number }[];
  offers: ProductDto[]; events: { id: string; title: string; status: string; scheduledAt: string; business?: string }[];
  competitions: { id: string; title: string; business?: string }[]; videos: VideoDto[]; privacy: string;
}

export default async function LocalPage({ searchParams }: { searchParams: Promise<{ city?: string; radius?: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const sp = await searchParams;
  if (!(await getFlags()).local_discovery) notFound();
  const me = await getMe().catch(() => null);
  const fallback = CITIES.find((c) => c.country === me?.country) ?? CITIES[0]!;
  const city = getCity(sp.city) ?? fallback;
  const radius = (LOCAL_RADII_KM as readonly number[]).includes(Number(sp.radius)) ? Number(sp.radius) : 50;
  const d = await serverApi<LocalData>(`/local?city=${city.id}&radius=${radius}`);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><MapPin className="size-7 text-volt-400" aria-hidden /><Tr>{"Near"}</Tr>{" "}<bdi>{city.name}</bdi></h1>
      <p className="mt-2 text-ink-300">{d.privacy}</p>
      <form className="mt-6 flex flex-wrap items-end gap-3" aria-label={tr("Choose an area")}>
        <label className="text-sm"><span className="mb-1 block text-ink-300"><Tr>{"City"}</Tr></span>
          <select name="city" defaultValue={city.id} className="h-10 rounded-full bg-white/5 px-3 text-sm ring-1 ring-white/15">
            {COUNTRIES.map((c) => (
              <optgroup key={c.code} label={c.name} className="bg-ink-900">{CITIES.filter((x) => x.country === c.code).map((x) => <option key={x.id} value={x.id} className="bg-ink-900"><bdi>{x.name}</bdi></option>)}</optgroup>
            ))}
          </select>
        </label>
        <label className="text-sm"><span className="mb-1 block text-ink-300"><Tr>{"Distance"}</Tr></span>
          <select name="radius" defaultValue={String(radius)} className="h-10 rounded-full bg-white/5 px-3 text-sm ring-1 ring-white/15">
            {LOCAL_RADII_KM.map((r) => <option key={r} value={r} className="bg-ink-900">{r === 0 ? "This city only" : `Within ${r} km`}</option>)}
          </select>
        </label>
        <button type="submit" className="h-10 rounded-full bg-volt-400 px-4 text-sm font-semibold text-ink-950"><Tr>{"Show"}</Tr></button>
        <NearMe radius={radius} />
      </form>
      {d.area.length > 1 && <p className="mt-3 text-sm text-ink-400"><Tr>{"Including"}</Tr>{" "}{d.area.filter((a) => a.id !== city.id).map((a) => `${a.name} (${a.km} km)`).join(", ")}.</p>}

      {d.businesses.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<MapPin className="size-6" aria-hidden />} title={tr("No businesses listed here yet")}><Tr>{"Try a wider distance or another city."}</Tr></EmptyState>
      ) : (
        <>
          <section aria-labelledby="loc-biz" className="mt-8">
            <h2 id="loc-biz" className="mb-3 font-display text-xl font-semibold"><Tr>{"Businesses"}</Tr></h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {d.businesses.map((b) => (
                <li key={b.id}>
                  <Link href={`/b/${b.slug}`} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 hover:bg-white/[0.06]">
                    <Avatar name={b.name} src={b.logoUrl} size={44} square />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 font-semibold text-white"><bdi>{b.name}</bdi><VerificationBadge status={b.verificationStatus} compact /></span>
                      <span className="block truncate text-xs text-ink-300"><Tr>{b.category}</Tr>{b.city && ` · ${b.city}`}{b.km > 0 && ` · ${b.km} km`}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {(d.events.length > 0 || d.competitions.length > 0) && (
            <section aria-labelledby="loc-events" className="mt-10">
              <h2 id="loc-events" className="mb-3 font-display text-xl font-semibold"><Tr>{"Happening nearby"}</Tr></h2>
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {d.events.map((e) => <li key={e.id}><Link href={`/live/${e.id}`} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 hover:bg-white/[0.06]"><Radio className="size-5 text-danger-500" aria-hidden /><span><span className="block font-semibold"><bdi><Tr>{String(e.title ?? "")}</Tr></bdi></span><span className="text-xs text-ink-300">{e.business} · <Tr>{e.status === "live" ? "Live now" : new Date(e.scheduledAt).toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" })}</Tr></span></span></Link></li>)}
                {d.competitions.map((c) => <li key={c.id}><Link href={`/c/${c.id}`} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 hover:bg-white/[0.06]"><Trophy className="size-5 text-gold-400" aria-hidden /><span><span className="block font-semibold"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></span><span className="text-xs text-ink-300">{c.business}{" "}<Tr>{"· open now"}</Tr></span></span></Link></li>)}
              </ul>
            </section>
          )}
          {d.offers.length > 0 && (
            <section aria-labelledby="loc-offers" className="mt-10">
              <h2 id="loc-offers" className="mb-3 font-display text-xl font-semibold"><Tr>{"Offers & services"}</Tr></h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{d.offers.map((p) => <ProductCard key={p.id} product={p} />)}</div>
            </section>
          )}
          {d.videos.length > 0 && (
            <section aria-labelledby="loc-videos" className="mt-10">
              <h2 id="loc-videos" className="mb-3 font-display text-xl font-semibold"><Tr>{"Latest videos"}</Tr></h2>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">{d.videos.map((v) => <VideoTile key={v.id} video={v} />)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
