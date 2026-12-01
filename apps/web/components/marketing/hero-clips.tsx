"use client";

import clsx from "clsx";
import { Eye, Heart, ShoppingBag, Trophy } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { compact } from "@/lib/format";
import type { VideoDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";

/**
 * Three real videos from the trending feed, playing silently on a loop (posters only when the
 * visitor prefers reduced motion). Each one opens its video page.
 */
export function HeroClips({ videos }: { videos: VideoDto[] }) {
  const [still, setStill] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setStill(mq.matches);
    const on = () => setStill(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  return (
    <div className="grid grid-cols-3 gap-3 sm:gap-4">
      {videos.slice(0, 3).map((v, i) => <Clip key={v.id} v={v} still={still} raised={i === 1} />)}
    </div>
  );
}

function Clip({ v, still, raised }: { v: VideoDto; still: boolean; raised: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (still) el.pause();
    else el.play().catch(() => {});
  }, [still]);

  const name = v.business?.name ?? `@${v.creator.handle}`;
  const product = v.products[0];
  return (
    <Link href={`/v/${v.id}`}
      className={clsx("group relative block aspect-[9/16] min-w-0 overflow-hidden rounded-2xl bg-ink-800 shadow-pop ring-1 ring-white/10", raised && "sm:-translate-y-6")}>
      <video ref={ref} src={v.playbackUrl} poster={v.posterUrl ?? undefined} muted loop playsInline preload="metadata" autoPlay={!still}
        aria-hidden tabIndex={-1} className="size-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30" />
      <div className="absolute inset-x-2 top-2 flex flex-wrap gap-1">
        {v.competition ? (
          <span className="flex items-center gap-1 rounded-full bg-gold-400 px-2 py-0.5 text-[10px] font-bold text-ink-950"><Trophy className="size-3" aria-hidden /><Tr>{"Entry"}</Tr></span>
        ) : (
          <span className="flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-semibold text-white"><Eye className="size-3" aria-hidden />{compact(v.counts.views)}<span className="sr-only">{" "}<Tr>{"views"}</Tr></span></span>
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 p-2.5 text-white sm:p-3">
        <p className="truncate text-[12px] font-semibold sm:text-[13px]">{name}</p>
        {v.competition ? (
          <p className="truncate text-[11px] text-gold-300"><bdi>{v.competition.title}</bdi></p>
        ) : (
          <p className="hidden truncate text-[11px] text-white/75 sm:block"><bdi>{v.caption}</bdi></p>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-semibold text-white/85 sm:text-[11px]">
          {product && <span className="flex items-center gap-1 rounded-full bg-white px-1.5 py-0.5 text-ink-950"><ShoppingBag className="size-3" aria-hidden /><Tr>{"Shop"}</Tr></span>}
          <span className="flex items-center gap-1"><Heart className="size-3" aria-hidden />{compact(v.counts.likes)}<span className="sr-only">{" "}<Tr>{"likes"}</Tr></span></span>
        </p>
      </div>
    </Link>
  );
}
