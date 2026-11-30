/**
 * X3 discovery: feed controls ("show less", reset), similar offerings, Live Trend Radar and local discovery.
 */
import {
  businesses, categories, competitions, feedFeedback, liveEvents, products, videoMetricsDaily, videos, type Db,
} from "@vybe/db";
import {
  CITIES, citiesWithin, computeTrends, COUNTRY_CODES, feedFeedbackSchema, getCity, LOCAL_RADII_KM, TREND_WINDOWS, TREND_RULES, type TrendRow, type TrendWindow,
} from "@vybe/domain";
import { and, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { requireUser } from "../lib/session";
import { isPublic, loadProducts, publicProduct } from "./catalog/service";
import type { ModulePlugin } from "./types";
import { hydrate, publicEligibility, videoSelect } from "./videos/query";

const DAY = 86_400_000;
const dayStr = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Short-lived cache for trend computations (they're aggregate and identical for everyone with the same filters). */
const trendCache = new Map<string, { at: number; value: unknown }>();
const TREND_TTL = 60_000;

export const discoveryRoutes: ModulePlugin = async (app, { db }) => {
  // ───────────── Feed controls ─────────────

  app.post("/feed/feedback", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["feed"], body: feedFeedbackSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "feed_controls", req.user);
    await db.insert(feedFeedback).values({ userId: user.id, kind: req.body.kind, targetId: req.body.targetId }).onConflictDoNothing();
    return reply.status(201).send({ ok: true });
  });

  app.get("/me/feed-preferences", { schema: { tags: ["feed"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select().from(feedFeedback).where(eq(feedFeedback.userId, user.id)).orderBy(desc(feedFeedback.createdAt));
    const bizIds = rows.filter((r) => r.kind === "less_business").map((r) => r.targetId);
    const names = bizIds.length ? new Map((await db.select({ id: businesses.id, name: businesses.name }).from(businesses).where(inArray(businesses.id, bizIds))).map((b) => [b.id, b.name])) : new Map();
    const cats = new Map((await db.select({ slug: categories.slug, name: categories.name }).from(categories)).map((c) => [c.slug, c.name]));
    return {
      data: rows.map((r) => ({
        kind: r.kind, targetId: r.targetId, createdAt: r.createdAt,
        label: r.kind === "hide_video" ? "A hidden video" : r.kind === "less_business" ? `Less from ${names.get(r.targetId) ?? "a business"}` : `Less ${cats.get(r.targetId) ?? r.targetId}`,
      })),
    };
  });

  app.delete("/me/feed-preferences", { schema: { tags: ["feed"], querystring: z.object({ kind: z.string().max(20).optional(), targetId: z.string().max(80).optional() }) } }, async (req, reply) => {
    const user = requireUser(req);
    const { kind, targetId } = req.query;
    await db.delete(feedFeedback).where(and(eq(feedFeedback.userId, user.id), kind ? eq(feedFeedback.kind, kind) : undefined, targetId ? eq(feedFeedback.targetId, targetId) : undefined));
    return reply.status(204).send();
  });

  // ───────────── Video-to-product: similar offerings ─────────────

  app.get("/products/:id/similar", { schema: { tags: ["catalog"], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const [p] = await db.select({ p: products, status: businesses.status }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).where(eq(products.id, req.params.id));
    if (!p || !isPublic(p.p, p.status)) throw notFound("Product");
    const ids = (await db.select({ id: products.id }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId))
      .where(and(eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active"), ne(products.businessId, p.p.businessId),
        eq(products.kind, p.p.kind), p.p.categoryId ? eq(products.categoryId, p.p.categoryId) : undefined))
      .orderBy(desc(products.updatedAt)).limit(8)).map((r) => r.id);
    const list = await loadProducts(db, ids, req.user?.country ?? null);
    return { data: list.filter((x) => x.availability.available).map(publicProduct) };
  });

  // ───────────── Live Trend Radar ─────────────

  const trendQuery = z.object({
    window: z.enum(Object.keys(TREND_WINDOWS) as [TrendWindow, ...TrendWindow[]]).default("7d"),
    country: z.enum(COUNTRY_CODES).optional(),
    category: z.string().max(40).optional(),
  });

  app.get("/trends", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["trends"], querystring: trendQuery } }, async (req) => {
    await requireFlag(db, "trend_radar", req.user ?? null);
    const { window, country, category } = req.query;
    const viewer = req.user ?? null;
    const key = JSON.stringify([window, country, category, viewer ? "u" : "a", viewer?.country, !!viewer?.birthDate]);
    const hit = trendCache.get(key);
    const base = hit && Date.now() - hit.at < TREND_TTL ? (hit.value as Awaited<ReturnType<typeof compute>>) : await compute();
    if (!hit || hit.value !== base) trendCache.set(key, { at: Date.now(), value: base });

    async function compute() {
      const days = TREND_WINDOWS[window];
      const now = Date.now();
      const from = dayStr(now - (days - 1) * DAY), prevFrom = dayStr(now - (2 * days - 1) * DAY);
      const eligible = publicEligibility(viewer, viewer?.country ?? null);
      const vids = await videoSelect(db).where(and(eligible, sql`cardinality(${videos.hashtags}) > 0`, country ? eq(videos.country, country) : undefined,
        category ? sql`${businesses.categoryId} = (select id from ${categories} where slug = ${category})` : undefined)).limit(2000);
      if (!vids.length) return { trends: [], withheld: { privacy: 0, concentration: 0 } };
      const metrics = await db.select({
        videoId: videoMetricsDaily.videoId,
        views: sql<number>`coalesce(sum(${videoMetricsDaily.views}) filter (where ${videoMetricsDaily.day} >= ${from}), 0)::int`,
        prev: sql<number>`coalesce(sum(${videoMetricsDaily.views}) filter (where ${videoMetricsDaily.day} < ${from}), 0)::int`,
        unique: sql<number>`coalesce(sum(${videoMetricsDaily.uniqueViewers}) filter (where ${videoMetricsDaily.day} >= ${from}), 0)::int`,
        interactions: sql<number>`coalesce(sum(${videoMetricsDaily.likes} + ${videoMetricsDaily.comments} + ${videoMetricsDaily.saves} + ${videoMetricsDaily.shares}) filter (where ${videoMetricsDaily.day} >= ${from}), 0)::int`,
      }).from(videoMetricsDaily).where(and(inArray(videoMetricsDaily.videoId, vids.map((v) => v.v.id)), gte(videoMetricsDaily.day, prevFrom))).groupBy(videoMetricsDaily.videoId);
      const m = new Map(metrics.map((x) => [x.videoId, x]));
      const rows: TrendRow[] = vids.flatMap((v) => {
        const x = m.get(v.v.id);
        if (!x || x.views === 0) return [];
        return [...new Set(v.v.hashtags)].map((tag) => ({ tag, videoId: v.v.id, source: v.business?.id ?? v.v.ownerUserId, views: x.views, uniqueViewers: x.unique, prevViews: x.prev, interactions: x.interactions }));
      });
      const r = computeTrends(rows, 15);
      // Link each trend to its top videos, businesses and any competition using the hashtag.
      const enriched = await Promise.all(r.trends.map(async (t) => {
        const tagRows = rows.filter((x) => x.tag === t.tag).sort((a, b) => b.views - a.views);
        const top = vids.filter((v) => tagRows.slice(0, 3).some((x) => x.videoId === v.v.id));
        const [comp] = await db.select({ id: competitions.id, title: competitions.title }).from(competitions)
          .where(and(inArray(competitions.status, ["active", "scheduled"]), sql`lower(${competitions.entryRules}->>'requiredHashtag') = ${t.tag.toLowerCase()}`)).limit(1);
        const bizs = [...new Map(top.filter((v) => v.business?.id).map((v) => [v.business!.id, { name: v.business!.name, slug: v.business!.slug }])).values()];
        return { ...t, videos: await hydrate(db, viewer, top), businesses: bizs, competition: comp ?? null };
      }));
      return { trends: enriched, withheld: r.withheld };
    }
    return { window, country: country ?? null, category: category ?? null, ...base, rules: TREND_RULES, note: "Trends count views and interactions from public videos. Topics with too few people, or driven mostly by one account, aren't shown." };
  });

  // ───────────── Local discovery ─────────────

  app.get("/cities", { schema: { tags: ["local"] } }, async () => ({ data: CITIES }));

  const localQuery = z.object({ city: z.string().max(40), radius: z.coerce.number().int().refine((r) => (LOCAL_RADII_KM as readonly number[]).includes(r)).default(50) });
  app.get("/local", { schema: { tags: ["local"], querystring: localQuery } }, async (req) => {
    await requireFlag(db, "local_discovery", req.user ?? null);
    const city = getCity(req.query.city);
    if (!city) throw notFound("City");
    const area = citiesWithin(city, req.query.radius);
    const viewer = req.user ?? null;
    const bizRows = await db.select({ b: businesses, category: categories.name }).from(businesses).leftJoin(categories, eq(categories.id, businesses.categoryId))
      .where(and(eq(businesses.status, "active"), inArray(businesses.city, area.map((c) => c.id)))).limit(60);
    const ids = bizRows.map((r) => r.b.id);
    const [offers, events, comps, vids] = ids.length ? await Promise.all([
      db.select({ id: products.id }).from(products).where(and(inArray(products.businessId, ids), eq(products.status, "active"), eq(products.policyStatus, "approved")))
        .orderBy(desc(products.onSale), desc(products.updatedAt)).limit(12),
      db.select().from(liveEvents).where(and(inArray(liveEvents.businessId, ids), inArray(liveEvents.status, ["scheduled", "live"]))).orderBy(liveEvents.scheduledAt).limit(6),
      db.select({ id: competitions.id, title: competitions.title, endAt: competitions.endAt, businessId: competitions.businessId }).from(competitions)
        .where(and(inArray(competitions.businessId, ids), eq(competitions.status, "active"))).limit(6),
      videoSelect(db).where(and(publicEligibility(viewer, viewer?.country ?? null), inArray(videos.businessId, ids))).orderBy(desc(videos.publishedAt)).limit(12),
    ]) : [[], [], [], []];
    const prods = await loadProducts(db, offers.map((o) => o.id), viewer?.country ?? null);
    return {
      city, area,
      businesses: bizRows.map(({ b, category }) => ({ id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, tagline: b.tagline, category, verificationStatus: b.verificationStatus, city: getCity(b.city)?.name ?? null, km: area.find((a) => a.id === b.city)?.km ?? 0 }))
        .sort((x, y) => x.km - y.km),
      offers: prods.map(publicProduct),
      events: events.map((e) => ({ id: e.id, title: e.title, status: e.status, scheduledAt: e.scheduledAt, business: bizRows.find((r) => r.b.id === e.businessId)?.b.name })),
      competitions: comps.map((c) => ({ ...c, business: bizRows.find((r) => r.b.id === c.businessId)?.b.name })),
      videos: await hydrate(db, viewer, vids),
      privacy: "Your location isn't stored. “Near me” picks the nearest city in your browser.",
    };
  });

  void lt;
};

export type { Db };
