import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { VideoTile } from "@/components/video/video-tile";
import { compact } from "@/lib/format";
import { serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";
import type { CreatorStats } from "@/lib/x3-types";

interface Creator {
  handle: string; displayName: string; avatarUrl: string | null; bio: string | null; headline: string; categories: string[]; city: { name: string } | null;
  availability: string; ratesNote: string | null; portfolio: VideoDto[]; stats: CreatorStats | null;
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  return { title: `@${(await params).handle} · Creator` };
}

export default async function CreatorPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  let c: Creator;
  try {
    c = (await serverApi<{ creator: Creator }>(`/creators/${encodeURIComponent(handle)}`)).creator;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={c.displayName} src={c.avatarUrl} size={72} />
        <div>
          <h1 className="font-display text-3xl font-bold">{c.displayName}</h1>
          <p className="text-ink-300">@{c.handle}{c.city && ` · ${c.city.name}`} · {c.availability === "open" ? "Open to work" : c.availability === "limited" ? "Limited availability" : "Not taking work"}</p>
        </div>
      </div>
      <p className="mt-4 text-lg text-ink-100">{c.headline}</p>
      {c.bio && <p className="mt-2 text-ink-300">{c.bio}</p>}
      <dl className="mt-4 flex flex-wrap gap-6 text-sm">
        {c.ratesNote && <div><dt className="text-ink-400">Rates</dt><dd>{c.ratesNote}</dd></div>}
        {c.stats && <div><dt className="text-ink-400">Last 90 days</dt><dd>{compact(c.stats.views90d)} views · {compact(c.stats.likes90d)} likes · {c.stats.videos} videos</dd></div>}
      </dl>
      <p className="mt-4 text-sm text-ink-400">Businesses can invite this creator from Studio → Creators. Payments are arranged directly between business and creator; VYBE records the agreement.</p>
      {c.portfolio.length > 0 && (
        <section aria-labelledby="portfolio" className="mt-8">
          <h2 id="portfolio" className="mb-3 font-display text-xl font-semibold">Portfolio</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{c.portfolio.map((v) => <VideoTile key={v.id} video={v} showAuthor={false} />)}</div>
        </section>
      )}
    </div>
  );
}
