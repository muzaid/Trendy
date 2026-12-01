"use client";

import clsx from "clsx";
import { ChevronLeft, ChevronRight, Flag, ShoppingBag, Trophy, Volume2, VolumeX, X, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { ReportDialog } from "@/components/video/report-dialog";
import { relativeTime } from "@/lib/format";
import { useTr, useFormatLocale } from "@/components/i18n/provider";
import { Tr } from "@/components/i18n/tr";

export interface StoryItem {
  id: string; caption: string; createdAt: string; expiresAt: string; seen?: boolean;
  media: { kind: string; url: string; posterUrl: string | null };
  sticker: { kind: "product" | "competition" | "link"; label: string; sub: string | null; link: string } | null;
}
export interface StoryGroup {
  business: { id: string; name: string; slug: string; logoUrl: string | null; verified: boolean };
  followed: boolean; allSeen: boolean; stories: StoryItem[];
}

const IMAGE_MS = 5000;

/** Horizontal rail of businesses with live stories. Hidden when there are none (or stories aren't available locally). */
export function StoriesRail({ signedIn, filterSlug, className }: { signedIn: boolean; filterSlug?: string; className?: string }) {
  const tr = useTr();
  const [groups, setGroups] = useState<StoryGroup[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/v1/stories", { credentials: "same-origin" }).then((r) => r.json()).then((d) => setGroups((d.data as StoryGroup[]).filter((g) => !filterSlug || g.business.slug === filterSlug))).catch(() => setGroups([]));
  }, [filterSlug]);
  if (!groups?.length) return null;
  return (
    <>
      <ul className={clsx("flex gap-4 overflow-x-auto pb-2 [scrollbar-width:none]", className)} aria-label={tr("Stories")}>
        {groups.map((g, i) => (
          <li key={g.business.id} className="relative shrink-0">
            <button onClick={() => setOpen(i)} className="flex w-[72px] flex-col items-center gap-1.5 text-center">
              <span aria-hidden className={clsx("rounded-[22px] p-[3px]", g.allSeen ? "bg-white/15" : "bg-gradient-to-tr from-volt-400 via-gold-400 to-volt-300")}>
                <span className="block rounded-[19px] bg-ink-950 p-[2px]"><Avatar name={g.business.name} src={g.business.logoUrl} size={58} square /></span>
              </span>
              <span className="w-full truncate text-xs text-ink-200"><bdi>{g.business.name}</bdi><span className="sr-only">{" "}<Tr>{"stories"}</Tr><Tr>{g.allSeen ? " (seen)" : ""}</Tr></span></span>
            </button>
          </li>
        ))}
      </ul>
      {open !== null && <StoryViewer groups={groups} start={open} signedIn={signedIn} onClose={() => setOpen(null)} onSeen={(gid, sid) => setGroups((gs) => gs!.map((g) => g.business.id !== gid ? g : { ...g, stories: g.stories.map((s) => s.id === sid ? { ...s, seen: true } : s), allSeen: g.stories.every((s) => s.id === sid || s.seen) }))} />}
    </>
  );
}

function StoryViewer({ groups, start, signedIn, onClose, onSeen }: { groups: StoryGroup[]; start: number; signedIn: boolean; onClose: () => void; onSeen: (groupId: string, storyId: string) => void }) {
  const tr = useTr();
  const loc = useFormatLocale();
  const [gi, setGi] = useState(start);
  const [si, setSi] = useState(() => Math.max(0, groups[start]!.stories.findIndex((s) => !s.seen)));
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [report, setReport] = useState(false);
  // Autoplay needs muted video; the viewer can turn sound on, and it stays on for the next stories.
  const [muted, setMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const toggleSound = () => {
    const v = videoRef.current;
    const next = !muted;
    setMuted(next);
    if (v) {
      v.muted = next;
      if (!next) void v.play().catch(() => {});
    }
  };
  const g = groups[gi]!;
  const s = g.stories[si]!;

  const next = useCallback(() => {
    if (si < g.stories.length - 1) { setSi(si + 1); return; }
    if (gi < groups.length - 1) { setGi(gi + 1); setSi(0); return; }
    onClose();
  }, [si, gi, g.stories.length, groups.length, onClose]);
  const prev = () => {
    if (si > 0) { setSi(si - 1); return; }
    if (gi > 0) { setGi(gi - 1); setSi(0); }
  };

  // Record a view once per story (signed-in viewers only; anonymous views aren't counted).
  useEffect(() => {
    setProgress(0);
    if (signedIn && !s.seen) {
      void fetch(`/api/v1/stories/${s.id}/view`, { method: "POST", credentials: "same-origin" }).catch(() => {});
      onSeen(g.business.id, s.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id]);

  // Images advance on a timer; videos advance when they end.
  useEffect(() => {
    if (s.media.kind === "video" || paused || report) return;
    const startedAt = Date.now() - progress * IMAGE_MS;
    const t = setInterval(() => {
      const p = (Date.now() - startedAt) / IMAGE_MS;
      if (p >= 1) { clearInterval(t); next(); } else setProgress(p);
    }, 50);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, paused, report]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft") prev(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const StickerIcon = s.sticker?.kind === "product" ? ShoppingBag : s.sticker?.kind === "competition" ? Trophy : ExternalLink;
  return (
    <div role="dialog" aria-modal="true" aria-label={`${g.business.name} story`} className="fixed inset-0 z-50 grid place-items-center bg-black/95">
      <div className="relative h-full max-h-[880px] w-full max-w-[480px] overflow-hidden bg-ink-950 sm:h-[92dvh] sm:rounded-3xl"
        onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)}>
        {s.media.kind === "video" ? (
          <video ref={videoRef} key={s.id} src={s.media.url} poster={s.media.posterUrl ?? undefined} autoPlay playsInline muted={muted} className="size-full object-cover"
            onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} onEnded={next} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={s.id} src={s.media.url} alt={s.caption || `${g.business.name} story`} className="size-full object-cover" />
        )}
        <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent p-3">
          <div className="flex gap-1" aria-hidden>
            {g.stories.map((x, i) => (
              <span key={x.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                <span className="block h-full bg-white" style={{ width: `${i < si ? 100 : i === si ? Math.round(progress * 100) : 0}%` }} />
              </span>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Link href={`/b/${g.business.slug}`} className="flex min-w-0 items-center gap-2">
              <Avatar name={g.business.name} src={g.business.logoUrl} size={32} square />
              <span className="truncate text-sm font-semibold text-white"><bdi>{g.business.name}</bdi></span>
            </Link>
            <span className="text-xs text-white/70">{relativeTime(s.createdAt, Date.now(), loc)}</span>
            {s.media.kind === "video" && (
              <button onPointerDown={(e) => e.stopPropagation()} onClick={toggleSound} className="ms-auto rounded-full p-1.5 text-white hover:bg-white/10"
                aria-label={tr(muted ? "Turn sound on" : "Turn sound off")} aria-pressed={!muted}>
                {muted ? <VolumeX className="size-5" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
              </button>
            )}
            <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setReport(true)} className={clsx(s.media.kind !== "video" && "ms-auto", "rounded-full p-1.5 text-white/80 hover:bg-white/10")} aria-label={tr("Report this story")}><Flag className="size-4" /></button>
            <button onPointerDown={(e) => e.stopPropagation()} onClick={onClose} className="rounded-full p-1.5 text-white hover:bg-white/10" aria-label={tr("Close stories")}><X className="size-5" /></button>
          </div>
        </div>
        <button className="absolute inset-y-16 start-0 w-1/3" aria-label={tr("Previous story")} onClick={prev}><ChevronLeft className="sr-only" /></button>
        <button className="absolute inset-y-16 end-0 w-1/3" aria-label={tr("Next story")} onClick={next}><ChevronRight className="sr-only" /></button>
        <div className="absolute inset-x-0 bottom-0 space-y-3 bg-gradient-to-t from-black/80 to-transparent p-4 pt-16">
          {s.caption && <p className="text-[15px] font-medium text-white"><bdi>{s.caption}</bdi></p>}
          {s.sticker && (
            <Link href={s.sticker.link} onPointerDown={(e) => e.stopPropagation()} className="flex items-center gap-3 rounded-2xl bg-white/95 p-3 text-ink-950 shadow-card">
              <span className="grid size-9 place-items-center rounded-xl bg-volt-400"><StickerIcon className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.sticker.label}</span>{s.sticker.sub && <span className="text-xs text-ink-600">{s.sticker.sub}</span>}</span>
            </Link>
          )}
        </div>
      </div>
      <ReportDialog open={report} onClose={() => setReport(false)} targetType="story" targetId={s.id} />
    </div>
  );
}
