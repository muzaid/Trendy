"use client";

import clsx from "clsx";
import { Bookmark, Heart, Link2, MessageCircle, MoreHorizontal, Music2, Play, Plus, RotateCcw, Share2, ShoppingBag, Trophy, Vote, Volume2, VolumeX } from "lucide-react";
import { priceLabel } from "@/components/product/product-card";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { sponsoredTap } from "@/lib/ad-click";
import { useRouter } from "next/navigation";
import { compact } from "@/lib/format";
import type { VideoDto } from "@/lib/types";
import { TranslateToggle } from "@/components/i18n/translate";
import { useAuthGate } from "./auth-gate";
import { FeedOptions } from "./feed-options";
import { shareLink } from "@/lib/share";
import { ReportDialog } from "./report-dialog";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface SlideCallbacks {
  onOpenComments: (v: VideoDto) => void;
  onFollowChange: (businessId: string, following: boolean) => void;
  muted: boolean;
  onToggleMute: () => void;
}

/** Caption text with hashtags turned into Discover links. */
function Caption({ text, expanded, onToggle }: { text: string; expanded: boolean; onToggle: () => void }) {
  const parts = text.split(/(#[\p{L}\p{N}_]{2,40})/u);
  return (
    <p className={clsx("text-[14px] leading-snug text-white/95", !expanded && "line-clamp-2")}>
      {parts.map((p, i) =>
        p.startsWith("#") ? (
          <Link key={i} href={`/discover?q=${encodeURIComponent(p)}`} className="font-semibold hover:underline">{p}</Link>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
      {text.length > 90 && (
        <button onClick={onToggle} className="ms-1 font-semibold text-white/70 hover:text-white"><Tr>{expanded ? "less" : "more"}</Tr></button>
      )}
    </p>
  );
}

const ENTRY_STATUS: Record<NonNullable<VideoDto["competition"]>["status"], string> = {
  active: "Open now", submission_closed: "Judging", judging: "Judging", finalized: "Results out",
};

export function VideoSlide({ video, active, preload, cb }: { video: VideoDto; active: boolean; preload: boolean; cb: SlideCallbacks }) {
  const tr = useTr();
  const toast = useToast();
  const gate = useAuthGate();
  const ref = useRef<HTMLVideoElement>(null);
  const [v, setV] = useState(video);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [burst, setBurst] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [options, setOptions] = useState(false);
  const [hidden, setHidden] = useState(false);
  const watch = useRef({ ms: 0, last: 0, completed: false });
  const lastTap = useRef(0);

  // Likes/saves/shares are owned by this slide; follow state and comment count are owned by the parent.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setV(video), [video.id]);
  useEffect(() => {
    setV((s) => ({
      ...s,
      viewer: { ...s.viewer, followingBusiness: video.viewer.followingBusiness },
      counts: { ...s.counts, comments: video.counts.comments },
    }));
  }, [video.viewer.followingBusiness, video.counts.comments]);

  // Play/pause with visibility; report the view when the slide is left.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (active && !userPaused) {
      // React doesn't reflect `muted` onto server-rendered <video>; browsers block unmuted autoplay.
      el.muted = cb.muted;
      el.play().catch(() => {
        // Autoplay with sound refused: fall back to muted playback.
        el.muted = true;
        if (!cb.muted) cb.onToggleMute();
        el.play().catch(() => setPlaying(false));
      });
    } else {
      el.pause();
    }
    if (!active && watch.current.ms > 0) {
      const { ms, completed } = watch.current;
      watch.current = { ms: 0, last: 0, completed: false };
      void fetch(`/api/v1/videos/${video.id}/views`, {
        method: "POST", keepalive: true, credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ watchMs: Math.min(Math.round(ms), 1_800_000), completed }),
      }).catch(() => {});
    }
    if (!active) setUserPaused(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, userPaused, video.id]);

  useEffect(() => {
    if (ref.current) ref.current.muted = cb.muted;
  }, [cb.muted]);

  function onTimeUpdate() {
    const el = ref.current!;
    const now = el.currentTime;
    const delta = now - watch.current.last;
    if (delta > 0 && delta < 1.5) watch.current.ms += delta * 1000;
    if (delta < -1 && watch.current.last > el.duration - 1.5) watch.current.completed = true; // looped
    watch.current.last = now;
    setProgress(el.duration ? now / el.duration : 0);
  }

  async function toggle(kind: "like" | "save") {
    if (!gate.require(kind === "like" ? "Log in to like videos" : "Log in to save videos")) return;
    const key = kind === "like" ? "liked" : "saved";
    const countKey = kind === "like" ? "likes" : "saves";
    const next = !v.viewer[key];
    setV((s) => ({ ...s, viewer: { ...s.viewer, [key]: next }, counts: { ...s.counts, [countKey]: Math.max(0, s.counts[countKey] + (next ? 1 : -1)) } }));
    try {
      const res = await api<{ active: boolean; count: number }>(`/videos/${v.id}/${kind}`, { method: next ? "PUT" : "DELETE" });
      setV((s) => ({ ...s, viewer: { ...s.viewer, [key]: res.active }, counts: { ...s.counts, [countKey]: res.count } }));
    } catch (e) {
      setV((s) => ({ ...s, viewer: { ...s.viewer, [key]: !next }, counts: { ...s.counts, [countKey]: Math.max(0, s.counts[countKey] + (next ? -1 : 1)) } }));
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    }
  }

  async function follow() {
    if (!v.business || !gate.require(`Log in to follow ${v.business.name}`)) return;
    const next = !v.viewer.followingBusiness;
    cb.onFollowChange(v.business.id, next);
    try {
      await api(`/businesses/${v.business.id}/follow`, { method: next ? "PUT" : "DELETE" });
      toast("success", next ? `Following ${v.business.name}` : `Unfollowed ${v.business.name}`);
    } catch (e) {
      cb.onFollowChange(v.business.id, !next);
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    }
  }

  async function share() {
    // An entry people can still vote for is shared as its "vote for me" page; everything else as the video.
    const c = v.competition;
    const voteLink = c?.votingOpen ? { path: `/c/${c.id}/e/${c.entryId}`, who: v.viewer.isOwner ? "me" : v.creator.displayName } : null;
    const r = await shareLink(voteLink
      ? { path: voteLink.path, title: `Vote for ${voteLink.who} in ${c!.title}`, text: v.viewer.isOwner ? `I entered ${c!.title} on VYBE. Tap to vote for my entry!` : `Vote for ${voteLink.who} in ${c!.title} on VYBE` }
      : { path: `/v/${v.id}`, title: v.business?.name ?? v.creator.displayName, text: v.caption.slice(0, 120) || "Watch this on VYBE" });
    if (r === "failed") { toast("error", tr("Couldn't share the link")); return; }
    if (r === "dismissed") return;
    if (r === "copied") toast("success", tr("Link copied. Paste it in WhatsApp, Instagram or anywhere."));
    void fetch(`/api/v1/videos/${v.id}/shares`, { method: "POST", credentials: "same-origin" }).then(() =>
      setV((s) => ({ ...s, counts: { ...s.counts, shares: s.counts.shares + 1 } })),
    );
  }

  function onSurfaceClick() {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      // double tap → like (never unlike)
      setBurst((b) => b + 1);
      if (!v.viewer.liked) void toggle("like");
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
    setTimeout(() => {
      if (lastTap.current === now) {
        const el = ref.current;
        if (!el) return;
        if (el.paused) { setUserPaused(false); void el.play(); } else { setUserPaused(true); el.pause(); }
      }
    }, 290);
  }

  /** Sponsored placements: count a click-through (once per day server-side). */
  const router = useRouter();
  const adClick = () => { if (v.sponsored) void sponsoredTap(v.sponsored.campaignId); };
  /** X5: the sponsored call to action records the tap (and click id), then opens its destination on VYBE. */
  const [ctaBusy, setCtaBusy] = useState(false);
  async function adCta() {
    if (!v.sponsored) return;
    setCtaBusy(true);
    const to = (await sponsoredTap(v.sponsored.campaignId)) ?? v.sponsored.destination ?? null;
    setCtaBusy(false);
    if (to) router.push(to);
  }
  const name = v.business?.name ?? v.creator.displayName;
  const href = v.business ? `/b/${v.business.slug}` : null;
  const actionBtn = "flex flex-col items-center gap-1 text-[12px] font-semibold text-white drop-shadow";
  const actionIcon = "grid size-12 place-items-center rounded-full bg-black/30 backdrop-blur-md transition-transform active:scale-90 md:bg-white/10 md:hover:bg-white/20";

  return (
    <article className="relative flex h-full w-full snap-start snap-always items-center justify-center gap-4 md:pt-16 md:pb-4" aria-label={`Video by ${name}`}>
      <div className="relative h-full w-full overflow-hidden bg-black md:aspect-[9/16] md:w-auto md:rounded-3xl md:shadow-pop md:ring-1 md:ring-white/10">
        <video
          ref={ref}
          src={v.playbackUrl}
          poster={v.posterUrl ?? undefined}
          preload={active || preload ? "auto" : "none"}
          playsInline
          loop
          muted={cb.muted}
          aria-label={v.altText || v.caption || `Video by ${name}`}
          className="absolute inset-0 size-full object-cover"
          onPlay={() => { setPlaying(true); setFailed(false); }}
          onPause={() => setPlaying(false)}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onTimeUpdate={onTimeUpdate}
          onError={() => { setFailed(true); setBuffering(false); }}
        />
        <button className="absolute inset-0 z-10 cursor-pointer" onClick={onSurfaceClick} aria-label={tr(playing ? "Pause video" : "Play video")} />

        {/* state overlays */}
        {buffering && active && !failed && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center"><Spinner className="size-9 text-white/80" /></div>}
        {!playing && active && !buffering && !failed && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center"><span className="grid size-16 place-items-center rounded-full bg-black/40 backdrop-blur"><Play className="size-7 translate-x-0.5 fill-white text-white" /></span></div>
        )}
        {failed && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-ink-950/80 p-6 text-center">
            <div>
              <p className="font-semibold"><Tr>{"This video can't be played right now."}</Tr></p>
              <button onClick={() => { setFailed(false); ref.current?.load(); void ref.current?.play(); }} className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20">
                <RotateCcw className="size-4" aria-hidden />{" "}<Tr>{"Try again"}</Tr></button>
            </div>
          </div>
        )}
        {burst > 0 && <Heart key={burst} className="pointer-events-none absolute top-1/2 left-1/2 z-20 size-28 -translate-1/2 animate-[pop_0.7s_ease-out_forwards] fill-volt-400 text-volt-400" aria-hidden />}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-1/2 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

        {/* mute */}
        <button onClick={cb.onToggleMute} className="absolute top-16 end-3 z-20 grid size-10 place-items-center rounded-full bg-black/30 text-white backdrop-blur md:top-4" aria-label={tr(cb.muted ? "Unmute" : "Mute")}>
          {cb.muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
        </button>

        {/* info */}
        <div className="absolute inset-x-0 bottom-0 z-20 space-y-2.5 p-4 pe-20 md:pe-4">
          <div className="flex items-center gap-2.5">
            {href ? (
              <Link href={href} onClick={adClick} className="flex min-w-0 items-center gap-2.5">
                <Avatar name={name} src={v.business?.logoUrl ?? v.creator.avatarUrl} size={38} square={!!v.business} />
                <span className="flex min-w-0 items-center gap-1 truncate font-semibold text-white">{name}{v.business && <VerificationBadge status={v.business.verificationStatus} compact />}</span>
              </Link>
            ) : (
              <span className="flex min-w-0 items-center gap-2.5">
                <Avatar name={name} src={v.creator.avatarUrl} size={38} />
                <span className="truncate font-semibold text-white">@{v.creator.handle}</span>
              </span>
            )}
            {v.business && !v.viewer.isOwner && (
              <button
                onClick={follow}
                className={clsx("shrink-0 rounded-full px-3.5 py-1 text-[13px] font-semibold transition", v.viewer.followingBusiness ? "bg-white/15 text-white" : "bg-volt-400 text-ink-950 hover:bg-volt-300")}
                aria-pressed={v.viewer.followingBusiness}
              >
                <Tr>{v.viewer.followingBusiness ? "Following" : "Follow"}</Tr>
              </button>
            )}
          </div>
          {v.sponsored && (
            <span className="flex items-center gap-2">
              <span className="inline-block rounded-md bg-gold-400 px-2 py-0.5 text-[11px] font-bold tracking-wide text-ink-950 uppercase">{v.sponsored.label}</span>
              <Link href="/ads/library" className="text-[11px] text-white/70 underline hover:text-white"><Tr>{"Why am I seeing this?"}</Tr></Link>
            </span>
          )}
          {v.sponsored?.cta && v.sponsored.destination && (
            <button type="button" onClick={() => void adCta()} aria-busy={ctaBusy || undefined}
              className="block w-full max-w-[320px] rounded-xl bg-volt-400 py-2 text-center text-sm font-bold text-ink-950 transition hover:bg-volt-300">{v.sponsored.cta}</button>
          )}
          {v.competition && (
            <Link
              href={`/c/${v.competition.id}`}
              className="inline-flex max-w-full items-center gap-2 rounded-full bg-black/45 py-1 pe-3 ps-1 text-[12.5px] text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-black/60"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-volt-400 text-ink-950"><Trophy className="size-3.5" aria-hidden /></span>
              <span className="truncate"><span className="font-semibold"><Tr>{"Entry"}</Tr></span> · <bdi>{v.competition.title}</bdi></span>
              <span className="shrink-0 text-white/75">{ENTRY_STATUS[v.competition.status]}</span>
            </Link>
          )}
          {v.competition?.status === "active" && (
            // Watching an entry → joining the challenge is one tap (Create opens with the challenge picked).
            <span className="flex gap-2">
              <Link href={`/create?competition=${v.competition.id}`} onClick={(e) => { if (!gate.require(`Log in to join ${v.competition!.title}`)) e.preventDefault(); }}
                className="inline-flex items-center gap-1.5 rounded-full bg-volt-400 px-3.5 py-1.5 text-[13px] font-bold text-ink-950 shadow-card transition hover:bg-volt-300">
                <Plus className="size-4" aria-hidden /><Tr>{"Join this challenge"}</Tr></Link>
              {v.competition.votingOpen && !v.viewer.isOwner && (
                <Link href={`/c/${v.competition.id}/e/${v.competition.entryId}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3.5 py-1.5 text-[13px] font-semibold text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-black/60">
                  <Vote className="size-4" aria-hidden /><Tr>{"Vote"}</Tr></Link>
              )}
            </span>
          )}
          {v.isSponsored && !v.sponsored && <span className="inline-block rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-bold tracking-wide text-ink-950 uppercase"><Tr>{"Paid partnership"}</Tr></span>}
          {(v.products?.length ?? 0) > 0 && (
            <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
              {v.products.map((p) => (
                <Link
                  key={p.id}
                  href={`/p/${p.id}`}
                  onClick={() => { adClick(); void fetch(`/api/v1/products/${p.id}/views`, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ source: "video" }) }).catch(() => {}); }}
                  className="flex max-w-[240px] shrink-0 items-center gap-2.5 rounded-xl bg-white/95 p-1.5 pe-3 text-ink-950 shadow-card transition hover:bg-white"
                >
                  <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-ink-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.images[0] ? <img src={p.images[0].url} alt="" className="size-full object-cover" /> : <ShoppingBag className="m-2.5 size-5 text-ink-500" aria-hidden />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-semibold"><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></span>
                    <span className="flex items-center gap-1.5 text-[12px] text-ink-600">
                      {priceLabel(p)}
                      {p.price?.onSale && <span className="rounded bg-volt-400 px-1 text-[10px] font-bold text-ink-950">−{p.price.maxDiscountPct}%</span>}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          )}
          {v.caption && <Caption text={v.caption} expanded={expanded} onToggle={() => setExpanded((e) => !e)} />}
          {v.caption && <TranslateToggle sourceType="video_caption" sourceId={v.id} />}
          {v.sound && !v.sponsored && (
            <Link href={`/sounds/${v.sound.videoId}`} className="inline-flex max-w-full items-center gap-1.5 text-[12.5px] text-white/90 hover:text-white">
              <Music2 className="size-3.5 shrink-0" aria-hidden /><span className="truncate"><bdi>{v.sound.title}</bdi> · {v.sound.by}</span>
            </Link>
          )}
        </div>

        {/* progress */}
        <div className="absolute inset-x-0 bottom-0 z-20 h-0.5 bg-white/15" aria-hidden><div className="h-full bg-volt-400 transition-[width] duration-200 ease-linear" style={{ width: `${progress * 100}%` }} /></div>

        {/* actions (inside on mobile) */}
        <div className="absolute end-3 bottom-24 z-20 flex flex-col items-center gap-4 md:hidden">
          {actions()}
        </div>
      </div>

      {/* actions (beside on desktop) */}
      <div className="hidden flex-col items-center gap-4 self-end pb-8 md:flex">
        {actions()}
      </div>

      {reporting && <ReportDialog open onClose={() => setReporting(false)} targetType="video" targetId={v.id} />}
      {options && <FeedOptions v={v} open onClose={() => setOptions(false)} onReport={() => { if (gate.require(tr("Log in to report content"))) setReporting(true); }} signedIn={gate.signedIn} onHidden={() => setHidden(true)} />}
      {hidden && <div className="absolute inset-0 z-30 grid place-items-center bg-ink-950/90 p-6 text-center text-sm text-ink-200" role="status"><Tr>{"Hidden. We won't show you this video again — scroll on."}</Tr></div>}
    </article>
  );

  function actions() {
    return (
      <>
        <button className={actionBtn} onClick={() => toggle("like")} aria-pressed={v.viewer.liked} aria-label={`Like, ${compact(v.counts.likes)} likes`}>
          <span className={actionIcon}><Heart className={clsx("size-6", v.viewer.liked && "fill-volt-400 text-volt-400")} /></span>
          {compact(v.counts.likes)}
        </button>
        <button className={actionBtn} onClick={() => cb.onOpenComments(v)} aria-label={`Comments, ${compact(v.counts.comments)}`}>
          <span className={actionIcon}><MessageCircle className="size-6" /></span>
          {compact(v.counts.comments)}
        </button>
        <button className={actionBtn} onClick={() => toggle("save")} aria-pressed={v.viewer.saved} aria-label={`Save, ${compact(v.counts.saves)} saves`}>
          <span className={actionIcon}><Bookmark className={clsx("size-6", v.viewer.saved && "fill-gold-400 text-gold-400")} /></span>
          {compact(v.counts.saves)}
        </button>
        <button className={actionBtn} onClick={share} aria-label={`Share, ${compact(v.counts.shares)} shares`}>
          <span className={actionIcon}>{typeof navigator !== "undefined" && "share" in navigator ? <Share2 className="size-6" /> : <Link2 className="size-6" />}</span>
          {compact(v.counts.shares)}
        </button>
        <button className={actionBtn} onClick={() => setOptions(true)} aria-label={tr("More: why you're seeing this, show less, report")}>
          <span className={clsx(actionIcon, "size-10")}><MoreHorizontal className="size-5" /></span>
        </button>
      </>
    );
  }
}

