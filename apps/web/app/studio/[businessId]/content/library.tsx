"use client";

import clsx from "clsx";
import { Archive, Clapperboard, ExternalLink, Eye, Heart, MessageCircle, Send, Share2, ShoppingBag, Trash2, Upload } from "lucide-react";
import { ShareSheet } from "@/components/share/share-sheet";
import { Dialog } from "@/components/ui/dialog";
import { ProductPicker } from "@/components/product/product-picker";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { compact, duration } from "@/lib/format";
import type { StudioVideo } from "@/lib/types";
import { LocalTime } from "@/components/ui/local-time";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "published", label: "Published" },
  { key: "draft", label: "Drafts" },
  { key: "review", label: "In review" },
  { key: "archived", label: "Archived" },
] as const;

function statusBadge(v: StudioVideo) {
  if (v.moderationStatus === "rejected") return <Badge tone="danger"><Tr>{"Rejected"}</Tr></Badge>;
  if (v.status === "published" && v.moderationStatus === "flagged") return <Badge tone="warning"><Tr>{"In review"}</Tr></Badge>;
  if (v.status === "published") return <Badge tone="success"><Tr>{v.visibility === "public" ? "Published" : v.visibility === "followers" ? "Followers only" : "Private"}</Tr></Badge>;
  if (v.status === "draft") return <Badge><Tr>{"Draft"}</Tr></Badge>;
  return <Badge tone="neutral"><Tr>{"Archived"}</Tr></Badge>;
}

export function ContentLibrary({ businessId, items, canManage }: { businessId: string; items: StudioVideo[]; canManage: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [kitFor, setKitFor] = useState<StudioVideo | null>(null);
  const [tagging, setTagging] = useState<StudioVideo | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [savingTags, setSavingTags] = useState(false);

  async function saveTags() {
    if (!tagging) return;
    setSavingTags(true);
    try {
      await api(`/videos/${tagging.id}/products`, { method: "PUT", body: { productIds: tagIds } });
      toast("success", tagIds.length ? `Tagged ${tagIds.length} product${tagIds.length === 1 ? "" : "s"}` : "Product tags removed");
      setTagging(null);
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't save tags");
    } finally {
      setSavingTags(false);
    }
  }

  const list = useMemo(() => items.filter((v) => {
    if (filter === "all") return true;
    if (filter === "review") return v.moderationStatus === "flagged" || v.moderationStatus === "pending" && v.status === "published";
    return v.status === filter;
  }), [items, filter]);

  const totals = useMemo(() => items.reduce((t, v) => ({
    views: t.views + v.last28d.views, likes: t.likes + v.counts.likes, comments: t.comments + v.counts.comments,
    watchMs: t.watchMs + v.last28d.watchMs, completions: t.completions + v.last28d.completions,
  }), { views: 0, likes: 0, comments: 0, watchMs: 0, completions: 0 }), [items]);

  async function act(v: StudioVideo, action: "publish" | "archive" | "delete") {
    setBusy(v.id);
    try {
      if (action === "delete") await api(`/videos/${v.id}`, { method: "DELETE" });
      else {
        const res = await api<{ video: { moderationStatus: string } }>(`/videos/${v.id}`, { method: "PATCH", body: { status: action === "publish" ? "published" : "archived" } });
        if (action === "publish" && res.video.moderationStatus === "flagged") toast("success", tr("Published — held for a quick review before it appears publicly."));
      }
      if (action !== "publish") toast("success", action === "delete" ? "Video deleted" : "Video archived");
      else toast("success", tr("Video published"));
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
      setConfirmDelete(null);
    }
  }

  if (items.length === 0) {
    return (
      <EmptyState icon={<Clapperboard className="size-6" aria-hidden />} title={tr("No videos yet")}
        action={canManage ? <ButtonLink href={`/create?business=${businessId}`} icon={<Upload className="size-4" aria-hidden />}><Tr>{"Upload your first video"}</Tr></ButtonLink> : undefined}><Tr>{"Short vertical videos are the fastest way to reach new customers on VYBE."}</Tr></EmptyState>
    );
  }

  const avgWatch = totals.views ? totals.watchMs / totals.views : 0;
  const completion = totals.views ? Math.round((totals.completions / totals.views) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Views · 28 days", compact(totals.views), "Qualified views (≥2s watched)"],
          ["Avg. watch time", `${(avgWatch / 1000).toFixed(1)}s`, "Per qualified view, 28 days"],
          ["Completion rate", `${completion}%`, "Watched to the end, 28 days"],
          ["Engagement", `${compact(totals.likes)} · ${compact(totals.comments)}`, "Likes · comments (all time)"],
        ].map(([label, value, hint]) => (
          <div key={label} className="rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-100">
            <p className="text-sm text-ink-500"><Tr>{label}</Tr></p>
            <p className="mt-1 font-display text-3xl font-bold text-ink-950">{value}</p>
            <p className="mt-1 text-xs text-ink-400"><Tr>{hint}</Tr></p>
          </div>
        ))}
      </div>
      <p className="text-xs text-ink-400"><Tr>{"Seed data includes synthetic view metrics for demonstration. See Analytics for trends over time."}</Tr></p>

      <Panel>
        <div className="mb-5 flex flex-wrap gap-1" role="tablist" aria-label={tr("Filter videos")}>
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", filter === f.key ? "bg-ink-900 text-white" : "text-ink-500 hover:bg-ink-50")}>
              <Tr>{String(f.label ?? "")}</Tr>
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-500"><Tr>{"No videos match this filter."}</Tr></p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {list.map((v) => (
              <li key={v.id} className="flex flex-col gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                <Link href={`/v/${v.id}`} className="relative block h-28 w-16 shrink-0 overflow-hidden rounded-xl bg-ink-100">
                  {v.posterUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.posterUrl} alt="" className="size-full object-cover" />
                  )}
                  {v.durationMs ? <span className="absolute end-1 bottom-1 rounded bg-black/60 px-1 text-[10px] font-semibold text-white">{duration(v.durationMs)}</span> : null}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">{statusBadge(v)}{v.isSponsored && <Badge tone="info"><Tr>{"Paid partnership"}</Tr></Badge>}</div>
                  <p className="mt-1.5 line-clamp-2 text-sm text-ink-800">{v.caption || <span className="text-ink-400"><Tr>{"No caption"}</Tr></span>}</p>
                  {v.moderationReason && v.moderationStatus !== "approved" && <p className="mt-1 text-xs text-warning-500">{v.moderationReason}</p>}
                  <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
                    <span>{v.publishedAt ? <><Tr>{"Published"}</Tr>{" "}<LocalTime iso={v.publishedAt} style="relative" /></> : <><Tr>{"Created"}</Tr>{" "}<LocalTime iso={v.createdAt} style="relative" /></>}</span>
                    <span className="flex items-center gap-1"><Eye className="size-3.5" aria-hidden />{compact(v.last28d.views)} <span className="sr-only"><Tr>{"views in 28 days"}</Tr></span></span>
                    <span className="flex items-center gap-1"><Heart className="size-3.5" aria-hidden />{compact(v.counts.likes)}</span>
                    <span className="flex items-center gap-1"><MessageCircle className="size-3.5" aria-hidden />{compact(v.counts.comments)}</span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <ButtonLink href={`/v/${v.id}`} size="sm" variant="outline-light" icon={<ExternalLink className="size-3.5" aria-hidden />}><Tr>{"View"}</Tr></ButtonLink>
                  {v.status === "published" && v.visibility === "public" && (
                    <Button size="sm" onClick={() => setKitFor(v)} icon={<Share2 className="size-3.5" aria-hidden />}><Tr>{"Share kit"}</Tr></Button>
                  )}
                  {canManage && (
                    <Button size="sm" variant="outline-light" icon={<ShoppingBag className="size-3.5" aria-hidden />} onClick={() => { setTagging(v); setTagIds(v.products.map((p) => p.id)); }}><Tr>{"Products"}</Tr>{v.products.length ? ` (${v.products.length})` : ""}
                    </Button>
                  )}
                  {canManage && v.status !== "published" && v.moderationStatus !== "rejected" && (
                    <Button size="sm" loading={busy === v.id} onClick={() => act(v, "publish")} icon={<Send className="size-3.5" aria-hidden />}><Tr>{"Publish"}</Tr></Button>
                  )}
                  {canManage && v.status === "published" && (
                    <Button size="sm" variant="outline-light" loading={busy === v.id} onClick={() => act(v, "archive")} icon={<Archive className="size-3.5" aria-hidden />}><Tr>{"Archive"}</Tr></Button>
                  )}
                  {canManage && (confirmDelete === v.id ? (
                    <>
                      <Button size="sm" variant="danger" loading={busy === v.id} onClick={() => act(v, "delete")}><Tr>{"Delete"}</Tr></Button>
                      <Button size="sm" variant="ghost" className="text-ink-600" onClick={() => setConfirmDelete(null)}><Tr>{"Cancel"}</Tr></Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" className="text-ink-500" onClick={() => setConfirmDelete(v.id)} aria-label={tr("Delete video")}><Trash2 className="size-4" aria-hidden /></Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Dialog open={!!tagging} onClose={() => setTagging(null)} title={tr("Tag products")} tone="light">
        {tagging && (
          <div className="space-y-5 p-5">
            <p className="line-clamp-2 text-sm text-ink-600"><Tr>{tagging.caption || "Untitled video"}</Tr></p>
            <ProductPicker businessId={businessId} value={tagIds} onChange={setTagIds} tone="light" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" className="text-ink-600" onClick={() => setTagging(null)}><Tr>{"Cancel"}</Tr></Button>
              <Button onClick={saveTags} loading={savingTags}><Tr>{"Save tags"}</Tr></Button>
            </div>
          </div>
        )}
      </Dialog>
      {kitFor && (
        <ShareSheet open kit onClose={() => setKitFor(null)}
          target={{ path: `/v/${kitFor.id}`, title: kitFor.business?.name ?? kitFor.creator.displayName, text: kitFor.caption.slice(0, 200), image: kitFor.posterUrl, videoId: kitFor.id, video: kitFor }} />
      )}
    </div>
  );
}
