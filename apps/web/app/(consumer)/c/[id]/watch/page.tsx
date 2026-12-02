import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Tr } from "@/components/i18n/tr";
import { FeedViewer } from "@/components/video/feed-viewer";
import type { CompetitionDetail } from "@/lib/competition-types";
import { getTr } from "@/lib/i18n/server";
import { serverApi, ServerApiError } from "@/lib/server";
import type { VideoDto } from "@/lib/types";

export const metadata: Metadata = { title: "Watch the entries" };

/** Swipe through a competition's accepted entries, with like, comment and share on each one. */
export default async function WatchEntriesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const tr = await getTr();
  const { id } = await params;
  const { v } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let detail: CompetitionDetail;
  let gallery: { data: VideoDto[]; entries: { entryId: string; videoId: string }[] };
  try {
    [detail, gallery] = await Promise.all([
      serverApi<CompetitionDetail>(`/competitions/${id}`),
      serverApi<{ data: VideoDto[]; entries: { entryId: string; videoId: string }[] }>(`/competitions/${id}/gallery`),
    ]);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  // Same order as the gallery: newest entries first.
  const order = new Map(gallery.entries.map((e, i) => [e.videoId, i]));
  const videos = [...gallery.data].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const start = Math.max(0, videos.findIndex((x) => x.id === v));
  const c = detail.competition;

  return (
    <div className="relative h-[calc(100dvh-4rem-4.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-4rem)]">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent px-4 pt-3 pb-8">
        <Link href={`/c/${c.id}`} className="pointer-events-auto inline-flex min-w-0 items-center gap-2 rounded-full bg-black/40 py-1.5 ps-2 pe-4 text-sm font-semibold backdrop-blur-md hover:bg-black/60">
          <ArrowLeft className="size-4 shrink-0 rtl:rotate-180" aria-hidden />
          <span className="truncate"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></span>
        </Link>
        <span className="pointer-events-auto ms-auto shrink-0 rounded-full bg-black/40 px-3 py-1.5 text-xs font-semibold backdrop-blur-md">
          {videos.length} <Tr>{videos.length === 1 ? "entry" : "entries"}</Tr>
        </span>
      </div>
      <h1 className="sr-only">{tr("Entries")}: <Tr>{String(c.title ?? "")}</Tr></h1>
      <FeedViewer endpoint={`/competitions/${c.id}/gallery`} initial={{ tab: "entries", data: videos, nextCursor: null }} emptyState="default" startIndex={start} />
    </div>
  );
}
