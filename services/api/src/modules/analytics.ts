import {
  businessFollows, businessMetricsDaily, businesses, productImages, productMetricsDaily, products, users, videoMetricsDaily, videos, shareEvents } from "@vybe/db";
import { analyticsQuerySchema, MIN_COHORT, pctChange } from "@vybe/domain";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { notFound } from "../lib/errors";
import { mediaUrl } from "../lib/media-url";
import { bumpBusiness, markUnique, viewerKey } from "../lib/metrics";
import { requireBusinessAccess } from "../lib/session";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

interface DayRow {
  day: string; views: number; uniqueViewers: number; watchMs: number; completions: number; likes: number; comments: number; saves: number; shares: number;
  profileViews: number; follows: number; unfollows: number; productViews: number; outboundClicks: number; videoTaps: number;
}
const EMPTY = (day: string): DayRow => ({
  day, views: 0, uniqueViewers: 0, watchMs: 0, completions: 0, likes: 0, comments: 0, saves: 0, shares: 0,
  profileViews: 0, follows: 0, unfollows: 0, productViews: 0, outboundClicks: 0, videoTaps: 0,
});
type Totals = Omit<DayRow, "day">;

function sum(rows: DayRow[]): Totals {
  const t = EMPTY("");
  for (const r of rows) for (const k of Object.keys(t) as (keyof DayRow)[]) if (k !== "day") (t[k] as number) += r[k] as number;
  const { day, ...rest } = t;
  void day;
  return rest;
}

export const analyticsRoutes: ModulePlugin = async (app, { db, config }) => {
  /** Daily series for [from, to] inclusive, every day present (zero-filled). */
  async function series(businessId: string, from: string, to: string): Promise<DayRow[]> {
    const [v, b, p] = await Promise.all([
      db.select({
        day: videoMetricsDaily.day,
        views: sql<number>`sum(${videoMetricsDaily.views})::int`, uniqueViewers: sql<number>`sum(${videoMetricsDaily.uniqueViewers})::int`,
        watchMs: sql<number>`sum(${videoMetricsDaily.watchMs})::float8`, completions: sql<number>`sum(${videoMetricsDaily.completions})::int`,
        likes: sql<number>`sum(${videoMetricsDaily.likes})::int`, comments: sql<number>`sum(${videoMetricsDaily.comments})::int`,
        saves: sql<number>`sum(${videoMetricsDaily.saves})::int`, shares: sql<number>`sum(${videoMetricsDaily.shares})::int`,
      }).from(videoMetricsDaily).innerJoin(videos, eq(videos.id, videoMetricsDaily.videoId))
        .where(and(eq(videos.businessId, businessId), gte(videoMetricsDaily.day, from), lte(videoMetricsDaily.day, to)))
        .groupBy(videoMetricsDaily.day),
      db.select().from(businessMetricsDaily).where(and(eq(businessMetricsDaily.businessId, businessId), gte(businessMetricsDaily.day, from), lte(businessMetricsDaily.day, to))),
      db.select({
        day: productMetricsDaily.day, productViews: sql<number>`sum(${productMetricsDaily.views})::int`,
        outboundClicks: sql<number>`sum(${productMetricsDaily.outboundClicks})::int`, videoTaps: sql<number>`sum(${productMetricsDaily.videoTaps})::int`,
      }).from(productMetricsDaily).innerJoin(products, eq(products.id, productMetricsDaily.productId))
        .where(and(eq(products.businessId, businessId), gte(productMetricsDaily.day, from), lte(productMetricsDaily.day, to)))
        .groupBy(productMetricsDaily.day),
    ]);
    const out: DayRow[] = [];
    for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= new Date(`${to}T00:00:00Z`).getTime(); t += DAY) {
      const day = iso(new Date(t));
      const row = EMPTY(day);
      Object.assign(row, v.find((x) => x.day === day) ?? {});
      const bb = b.find((x) => x.day === day);
      if (bb) Object.assign(row, { profileViews: bb.profileViews, follows: bb.follows, unfollows: bb.unfollows });
      Object.assign(row, p.find((x) => x.day === day) ?? {}, { day });
      row.watchMs = Math.round(Number(row.watchMs));
      out.push(row);
    }
    return out;
  }

  app.get("/businesses/:id/analytics", { schema: { tags: ["analytics"], params: idParam, querystring: analyticsQuerySchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "analytics.view");
    const days = req.query.days;
    const to = new Date();
    const from = new Date(to.getTime() - (days - 1) * DAY);
    const prevTo = new Date(from.getTime() - DAY);
    const prevFrom = new Date(prevTo.getTime() - (days - 1) * DAY);
    const [cur, prev] = await Promise.all([series(access.businessId, iso(from), iso(to)), series(access.businessId, iso(prevFrom), iso(prevTo))]);
    const totals = sum(cur);
    const previous = sum(prev);

    const [followersRow] = await db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(eq(businessFollows.businessId, access.businessId));

    // Where this business's videos were shared to (share sheet platform), in range.
    const shareRows = await db.select({ channel: shareEvents.channel, n: sql<number>`count(*)::int` }).from(shareEvents)
      .innerJoin(videos, eq(videos.id, shareEvents.videoId))
      .where(and(eq(videos.businessId, access.businessId), gte(shareEvents.createdAt, from)))
      .groupBy(shareEvents.channel).orderBy(desc(sql`count(*)`));

    // Top videos by views in range.
    const topVideoRows = await db.select({
      id: videos.id, caption: videos.caption, posterAssetId: sql<string | null>`(select poster_asset_id from media_assets m where m.id = ${videos.mediaAssetId})`,
      views: sql<number>`coalesce(sum(${videoMetricsDaily.views}),0)::int`, completions: sql<number>`coalesce(sum(${videoMetricsDaily.completions}),0)::int`,
      watchMs: sql<number>`coalesce(sum(${videoMetricsDaily.watchMs}),0)::float8`, likes: videos.likeCount,
    }).from(videos)
      .leftJoin(videoMetricsDaily, and(eq(videoMetricsDaily.videoId, videos.id), gte(videoMetricsDaily.day, iso(from))))
      .where(and(eq(videos.businessId, access.businessId), eq(videos.status, "published")))
      .groupBy(videos.id).orderBy(desc(sql`coalesce(sum(${videoMetricsDaily.views}),0)`)).limit(5);

    const topProductRows = await db.select({
      id: products.id, title: products.title,
      views: sql<number>`coalesce(sum(${productMetricsDaily.views}),0)::int`, clicks: sql<number>`coalesce(sum(${productMetricsDaily.outboundClicks}),0)::int`,
      taps: sql<number>`coalesce(sum(${productMetricsDaily.videoTaps}),0)::int`,
    }).from(products)
      .leftJoin(productMetricsDaily, and(eq(productMetricsDaily.productId, products.id), gte(productMetricsDaily.day, iso(from))))
      .where(and(eq(products.businessId, access.businessId), eq(products.status, "active")))
      .groupBy(products.id).orderBy(desc(sql`coalesce(sum(${productMetricsDaily.views}),0)`)).limit(5);
    const firstImages = topProductRows.length
      ? await db.select().from(productImages).where(inArray(productImages.productId, topProductRows.map((p) => p.id))).orderBy(asc(productImages.position))
      : [];

    // Audience: follower countries, suppressing any cohort smaller than MIN_COHORT.
    const countries = await db.select({ country: users.country, n: sql<number>`count(*)::int` }).from(businessFollows)
      .innerJoin(users, eq(users.id, businessFollows.userId)).where(eq(businessFollows.businessId, access.businessId)).groupBy(users.country);
    const shown = countries.filter((c) => c.n >= MIN_COHORT).sort((a, b) => b.n - a.n);
    const withheld = countries.filter((c) => c.n < MIN_COHORT).reduce((s, c) => s + c.n, 0);

    const deltas = Object.fromEntries(Object.keys(totals).map((k) => [k, pctChange(totals[k as keyof Totals], previous[k as keyof Totals])]));

    return {
      sharesByChannel: shareRows.map((r) => ({ channel: r.channel, shares: r.n })),
      range: { days, from: iso(from), to: iso(to), previousFrom: iso(prevFrom), previousTo: iso(prevTo) },
      totals: { ...totals, followers: followersRow?.n ?? 0, netFollows: totals.follows - totals.unfollows },
      previous,
      deltas,
      series: cur,
      topVideos: topVideoRows.map((v) => ({
        id: v.id, caption: v.caption, posterUrl: v.posterAssetId ? mediaUrl(v.posterAssetId) : null, views: v.views, likes: v.likes,
        completionRate: v.views ? Math.round((v.completions / v.views) * 100) : null, avgWatchMs: v.views ? Math.round(Number(v.watchMs) / v.views) : null,
      })),
      topProducts: topProductRows.map((p) => {
        const img = firstImages.find((i) => i.productId === p.id);
        return { id: p.id, title: p.title, imageUrl: img ? mediaUrl(img.mediaAssetId) : null, views: p.views, clicks: p.clicks, videoTaps: p.taps, clickThroughRate: p.views ? Math.round((p.clicks / p.views) * 1000) / 10 : null };
      }),
      audience: { followers: followersRow?.n ?? 0, countries: shown.map((c) => ({ country: c.country, followers: c.n })), withheldFollowers: withheld, minCohort: MIN_COHORT },
      definitions: {
        views: "Qualified video views (≥2s watched).",
        profileViews: "Business profile page views; unique viewers are counted once per day.",
        outboundClicks: "Taps on “Buy on merchant site”. Purchases happen on the merchant's site and aren't tracked by VYBE.",
        dataDelay: "Metrics update in real time in development; production roll-ups may lag up to 1 hour.",
      },
    };
  });

  app.get("/businesses/:id/analytics/export", { schema: { tags: ["analytics"], params: idParam, querystring: analyticsQuerySchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "analytics.view");
    const days = req.query.days;
    const to = new Date();
    const rows = await series(access.businessId, iso(new Date(to.getTime() - (days - 1) * DAY)), iso(to));
    const cols: (keyof DayRow)[] = ["day", "views", "uniqueViewers", "watchMs", "completions", "likes", "comments", "saves", "shares", "profileViews", "follows", "unfollows", "productViews", "videoTaps", "outboundClicks"];
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => r[c]).join(","))].join("\n");
    await audit(db, req, { action: "analytics.exported", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { days } });
    const slug = access.business.slug.replace(/[^a-z0-9-]/g, "");
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="vybe-${slug}-${days}d-${iso(to)}.csv"`)
      .send(csv);
  });

  // Profile view tracking (anonymous allowed, unique per viewer per day).
  app.post("/businesses/:id/views", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["analytics"], params: idParam } }, async (req, reply) => {
    const [b] = await db.select({ id: businesses.id, status: businesses.status }).from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b || b.status !== "active") throw notFound("Business");
    const unique = await markUnique(db, "business", b.id, viewerKey(req, config.sessionSecret));
    await bumpBusiness(db, b.id, { profileViews: 1, uniqueProfileViewers: unique });
    return reply.status(202).send({ ok: true });
  });
};
