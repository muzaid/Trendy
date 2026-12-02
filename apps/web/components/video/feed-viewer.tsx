"use client";

import { ChevronDown, ChevronUp, Compass, RefreshCw, Users, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api";
import type { FeedPage, VideoDto } from "@/lib/types";
import { CommentsPanel } from "./comments-panel";
import { VideoSlide } from "./video-slide";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface Props {
  /** Endpoint returning { data, nextCursor }. Cursor is appended as &cursor=. */
  endpoint: string;
  initial: FeedPage | null;
  initialError?: string | null;
  emptyState: "following" | "default";
  /** Open at this video (e.g. the entry someone tapped in a competition gallery). */
  startIndex?: number;
}

export function FeedViewer({ endpoint, initial, initialError = null, emptyState, startIndex = 0 }: Props) {
  const tr = useTr();
  const [items, setItems] = useState<VideoDto[]>(initial?.data ?? []);
  const [cursor, setCursor] = useState<string | null>(initial?.nextCursor ?? null);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(startIndex);
  const [muted, setMuted] = useState(true);
  const [follows, setFollows] = useState<Record<string, boolean>>({});
  const [commentsFor, setCommentsFor] = useState<VideoDto | null>(null);
  const [commentDelta, setCommentDelta] = useState<Record<string, number>>({});
  const [offline, setOffline] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  const loadMore = useCallback(async () => {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const page = await api<FeedPage>(`${endpoint}${endpoint.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`);
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.data.filter((d) => !seen.has(d.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load more videos");
    } finally {
      setLoading(false);
    }
  }, [cursor, endpoint, loading]);

  const retryInitial = useCallback(async () => {
    setLoading(true);
    try {
      const page = await api<FeedPage>(endpoint);
      setItems(page.data);
      setCursor(page.nextCursor);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the feed");
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  // Jump to the starting video once the slides are laid out.
  useEffect(() => {
    const root = scroller.current;
    if (root && startIndex > 0) root.scrollTo({ top: startIndex * root.clientHeight, behavior: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Which slide is on screen?
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { root, threshold: 0.6 },
    );
    root.querySelectorAll("[data-index]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items.length]);

  useEffect(() => {
    if (active >= items.length - 3) void loadMore();
  }, [active, items.length, loadMore]);

  const go = useCallback((dir: 1 | -1) => {
    const root = scroller.current;
    if (!root) return;
    const current = Math.round(root.scrollTop / root.clientHeight);
    const target = Math.max(0, Math.min(items.length - 1, current + dir));
    root.scrollTo({ top: target * root.clientHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [items.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (commentsFor || t?.closest("input, textarea, select, dialog, [contenteditable]")) return;
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); go(1); }
      if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); go(-1); }
      if (e.key === "m") setMuted((m) => !m);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, commentsFor]);

  const view = useMemo(
    () => items.map((v) => {
      const f = v.business ? follows[v.business.id] : undefined;
      const d = commentDelta[v.id] ?? 0;
      return f === undefined && d === 0 ? v : { ...v, viewer: { ...v.viewer, followingBusiness: f ?? v.viewer.followingBusiness }, counts: { ...v.counts, comments: v.counts.comments + d } };
    }),
    [items, follows, commentDelta],
  );

  if (items.length === 0) {
    if (error) {
      return (
        <div className="grid h-full place-items-center px-6">
          <EmptyState tone="dark" icon={<RefreshCw className="size-6" aria-hidden />} title={tr("We couldn't load the feed")} action={<Button onClick={retryInitial} loading={loading}><Tr>{"Try again"}</Tr></Button>}>{error}</EmptyState>
        </div>
      );
    }
    return (
      <div className="grid h-full place-items-center px-6">
        {emptyState === "following" ? (
          <EmptyState tone="dark" icon={<Users className="size-6" aria-hidden />} title={tr("Follow businesses to fill this feed")} action={<ButtonLink href="/discover"><Tr>{"Find businesses"}</Tr></ButtonLink>}><Tr>{"Videos from businesses you follow appear here, newest first."}</Tr></EmptyState>
        ) : (
          <EmptyState tone="dark" icon={<Compass className="size-6" aria-hidden />} title={tr("Nothing here yet")} action={<ButtonLink href="/discover"><Tr>{"Explore Discover"}</Tr></ButtonLink>}><Tr>{"There are no videos in this feed for your region yet."}</Tr></EmptyState>
        )}
      </div>
    );
  }

  return (
    <div className="relative h-full">
      {offline && (
        <p role="status" className="absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink-800 px-4 py-2 text-sm shadow-pop ring-1 ring-white/10 md:top-4">
          <WifiOff className="size-4 text-gold-400" aria-hidden />{" "}<Tr>{"You're offline"}</Tr></p>
      )}
      <div ref={scroller} className="h-full snap-y snap-mandatory overflow-y-auto overscroll-contain [scrollbar-width:none]" aria-label={tr("Video feed")} tabIndex={-1}>
        {view.map((v, i) => (
          <div key={v.id} data-index={i} className="h-full">
            <VideoSlide
              video={v}
              active={i === active && !commentsFor}
              preload={Math.abs(i - active) === 1}
              cb={{
                muted,
                onToggleMute: () => setMuted((m) => !m),
                onOpenComments: setCommentsFor,
                onFollowChange: (bid, f) => setFollows((s) => ({ ...s, [bid]: f })),
              }}
            />
          </div>
        ))}
        <div className="flex h-24 snap-end items-center justify-center text-sm text-ink-400">
          <Tr>{loading ? <Spinner className="size-5" /> : error ? (
            <Button variant="secondary" size="sm" onClick={loadMore}><Tr>{"Retry loading more"}</Tr></Button>
          ) : !cursor ? "You're all caught up" : null}</Tr>
        </div>
      </div>

      <div className="absolute top-1/2 end-6 z-20 hidden -translate-y-1/2 flex-col gap-3 lg:flex">
        <button onClick={() => go(-1)} disabled={active === 0} className="grid size-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30" aria-label={tr("Previous video")}><ChevronUp className="size-5" /></button>
        <button onClick={() => go(1)} disabled={active >= items.length - 1 && !cursor} className="grid size-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30" aria-label={tr("Next video")}><ChevronDown className="size-5" /></button>
      </div>

      <Dialog open={!!commentsFor} onClose={() => setCommentsFor(null)} title={`Comments${commentsFor ? ` · ${view.find((x) => x.id === commentsFor.id)?.counts.comments ?? 0}` : ""}`} variant="sheet">
        {commentsFor && <CommentsPanel videoId={commentsFor.id} onCountChange={(d) => setCommentDelta((s) => ({ ...s, [commentsFor.id]: (s[commentsFor.id] ?? 0) + d }))} />}
      </Dialog>
    </div>
  );
}
