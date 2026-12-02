import clsx from "clsx";
import { Eye, Heart, Play } from "lucide-react";
import Link from "next/link";
import { compact, duration } from "@/lib/format";
import type { VideoDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";

/** Poster grid tile linking to the video page. */
export function VideoTile({ video, showAuthor = true, className, href }: { video: VideoDto; showAuthor?: boolean; className?: string; href?: string }) {
  const name = video.business?.name ?? `@${video.creator.handle}`;
  return (
    <Link href={href ?? `/v/${video.id}`} className={clsx("group relative block aspect-[9/16] overflow-hidden rounded-2xl bg-ink-800 ring-1 ring-white/10", className)}>
      {video.posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={video.posterUrl} alt="" loading="lazy" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
      ) : (
        <div className="grid size-full place-items-center bg-gradient-to-br from-ink-700 to-ink-900"><Play className="size-8 text-ink-400" aria-hidden /></div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
      {video.durationMs ? <span className="absolute top-2 end-2 rounded-md bg-black/50 px-1.5 py-0.5 text-[11px] font-semibold text-white">{duration(video.durationMs)}</span> : null}
      {video.isSponsored && <span className="absolute top-2 start-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-ink-950 uppercase"><Tr>{"Paid"}</Tr></span>}
      <div className="absolute inset-x-0 bottom-0 p-3 text-white">
        {showAuthor && <p className="truncate text-[13px] font-semibold">{name}</p>}
        <p className="line-clamp-2 text-[12px] leading-snug text-white/80"><bdi>{video.caption}</bdi></p>
        <p className="mt-1.5 flex items-center gap-3 text-[11px] font-semibold text-white/80">
          <span className="flex items-center gap-1"><Eye className="size-3.5" aria-hidden />{compact(video.counts.views)}<span className="sr-only">{" "}<Tr>{"views"}</Tr></span></span>
          <span className="flex items-center gap-1"><Heart className="size-3.5" aria-hidden />{compact(video.counts.likes)}<span className="sr-only">{" "}<Tr>{"likes"}</Tr></span></span>
        </p>
      </div>
    </Link>
  );
}

export function VideoGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }, (_, i) => <div key={i} className="aspect-[9/16] animate-pulse rounded-2xl bg-white/5" />)}
    </div>
  );
}
