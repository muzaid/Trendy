import {
  adCampaigns, adDaily, adImpressions, businessMembers, businesses, categories, countryPolicies, mediaAssets, users, videos, type AdCampaign, type Db,
} from "@vybe/db";
import {
  AD_CPM_MINOR, AD_LIMITS, ageOn, adCampaignSchema, canServe, dailyBudget, evaluatePolicy, toMinor,
} from "@vybe/domain";
import { and, asc, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireStepUp } from "../lib/guards";
import { mediaUrl } from "../lib/media-url";
import { notify } from "../lib/notify";
import { requireBusinessAccess, type SessionUser } from "../lib/session";
import { requireStaff } from "./admin";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const today = (d = new Date()) => d.toISOString().slice(0, 10);
const spentMinor = (c: { spentMilli: number }) => Math.floor(c.spentMilli / 1000);

/** Mark finished campaigns completed (end date passed or budget spent). Cheap; runs before serving and listing. */
async function settle(db: Db, now = new Date()) {
  await db.update(adCampaigns).set({ status: "completed" })
    .where(and(inArray(adCampaigns.status, ["active", "paused"]), sql`(${adCampaigns.endAt} < ${now} or ${adCampaigns.spentMilli} >= ${adCampaigns.budgetMinor}::bigint * 1000)`));
}

/**
 * Choose a sponsored video for this viewer, or null. Never for anonymous viewers (age unknown), never under the
 * campaign's minimum age (always ≥ 18), only where ads are allowed in the viewer's country, within pacing and
 * the per-viewer daily frequency cap. Served = 1 impression (v1 counts on serve).
 */
export async function serveAd(db: Db, viewer: SessionUser | null, excludeVideoIds: string[], now = new Date()) {
  if (!viewer || viewer.status !== "active") return null;
  const age = ageOn(new Date(viewer.birthDate), now);
  if (age < AD_LIMITS.minAge) return null;
  const policies = await db.select().from(countryPolicies).where(eq(countryPolicies.featureKey, "ads"));
  if (!evaluatePolicy(policies, viewer.country, "ads", age, now).allowed) return null;
  // No blanket write per feed request: exhausted campaigns are completed lazily below (and by settle() on listings).
  const day = today(now);
  const candidates = await db.select({ c: adCampaigns, spentToday: sql<number>`coalesce(${adDaily.spentMilli}, 0)` })
    .from(adCampaigns).leftJoin(adDaily, and(eq(adDaily.campaignId, adCampaigns.id), eq(adDaily.day, day)))
    .innerJoin(businesses, eq(businesses.id, adCampaigns.businessId))
    .where(and(eq(adCampaigns.status, "active"), lte(adCampaigns.startAt, now), gt(adCampaigns.endAt, now), eq(businesses.status, "active"),
      sql`${viewer.country} = any(${adCampaigns.countries})`, lte(adCampaigns.minAge, age)))
    .orderBy(asc(adCampaigns.spentMilli));
  const seen = candidates.length
    ? await db.select().from(adImpressions).where(and(eq(adImpressions.viewerKey, viewer.id), eq(adImpressions.day, day), inArray(adImpressions.campaignId, candidates.map((x) => x.c.id))))
    : [];
  for (const { c, spentToday } of candidates) {
    if (excludeVideoIds.includes(c.videoId)) continue;
    if ((seen.find((s) => s.campaignId === c.id)?.count ?? 0) >= AD_LIMITS.frequencyPerUserPerDay) continue;
    if (spentMinor(c) >= c.budgetMinor) { await db.update(adCampaigns).set({ status: "completed" }).where(and(eq(adCampaigns.id, c.id), eq(adCampaigns.status, "active"))); continue; }
    if (!canServe({ status: c.status, startAt: c.startAt, endAt: c.endAt, budgetMinor: c.budgetMinor, spentMinor: spentMinor(c), spentTodayMinor: Math.floor(Number(spentToday) / 1000) }, now)) continue;
    // Own team's ads aren't shown to them (they'd inflate their own numbers).
    const [member] = await db.select({ id: businessMembers.id }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.userId, viewer.id), eq(businessMembers.status, "active"))).limit(1);
    if (member) continue;
    const cost = AD_CPM_MINOR[c.currency] ?? 500; // milli-minor per impression = CPM in minor units
    await db.insert(adImpressions).values({ campaignId: c.id, viewerKey: viewer.id, day, count: 1 })
      .onConflictDoUpdate({ target: [adImpressions.campaignId, adImpressions.viewerKey, adImpressions.day], set: { count: sql`${adImpressions.count} + 1` } });
    await db.insert(adDaily).values({ campaignId: c.id, day, impressions: 1, spentMilli: cost })
      .onConflictDoUpdate({ target: [adDaily.campaignId, adDaily.day], set: { impressions: sql`${adDaily.impressions} + 1`, spentMilli: sql`${adDaily.spentMilli} + ${cost}` } });
    await db.update(adCampaigns).set({ impressions: sql`${adCampaigns.impressions} + 1`, spentMilli: sql`${adCampaigns.spentMilli} + ${cost}` }).where(eq(adCampaigns.id, c.id));
    return c;
  }
  return null;
}

function view(c: AdCampaign) {
  return {
    id: c.id, name: c.name, objective: c.objective, videoId: c.videoId, currency: c.currency, budgetMinor: c.budgetMinor, spentMinor: spentMinor(c),
    startAt: c.startAt, endAt: c.endAt, countries: c.countries, minAge: c.minAge, status: c.status, reviewNote: c.reviewNote,
    impressions: c.impressions, clicks: c.clicks, ctr: c.impressions >= 100 ? Math.round((c.clicks / c.impressions) * 1000) / 10 : null,
    dailyBudgetMinor: dailyBudget(c.budgetMinor, c.startAt, c.endAt), cpmMinor: AD_CPM_MINOR[c.currency] ?? 500,
  };
}

export const adRoutes: ModulePlugin = async (app, { db }) => {
  const staffIds = async () => (await db.select({ id: users.id }).from(users).where(inArray(users.platformRole, ["moderator", "admin"]))).map((u) => u.id);

  // ───────────── Advertiser (business) ─────────────

  app.get("/businesses/:id/ads", { schema: { tags: ["ads"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await settle(db);
    const rows = await db.select().from(adCampaigns).where(eq(adCampaigns.businessId, access.businessId)).orderBy(desc(adCampaigns.createdAt));
    const daily = rows.length ? await db.select().from(adDaily).where(and(inArray(adDaily.campaignId, rows.map((r) => r.id)), gt(adDaily.day, today(new Date(Date.now() - 14 * 86_400_000))))).orderBy(asc(adDaily.day)) : [];
    const vids = rows.length ? await db.select({ id: videos.id, caption: videos.caption, poster: mediaAssets.posterAssetId }).from(videos).innerJoin(mediaAssets, eq(mediaAssets.id, videos.mediaAssetId)).where(inArray(videos.id, rows.map((r) => r.videoId))) : [];
    const [cat] = access.business.categoryId ? await db.select().from(categories).where(eq(categories.id, access.business.categoryId)) : [];
    return {
      data: rows.map((c) => {
        const v = vids.find((x) => x.id === c.videoId);
        return { ...view(c), video: v ? { id: v.id, caption: v.caption, posterUrl: v.poster ? mediaUrl(v.poster) : null } : null, daily: daily.filter((d) => d.campaignId === c.id).map((d) => ({ day: d.day, impressions: d.impressions, clicks: d.clicks, spentMinor: Math.floor(d.spentMilli / 1000) })) };
      }),
      eligibility: {
        verified: access.business.verificationStatus === "verified", restrictedCategory: !!cat?.restricted, active: access.business.status === "active",
      },
      cpm: AD_CPM_MINOR,
      billing: "mock",
    };
  });

  app.post("/businesses/:id/ads", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["ads"], params: idParam, body: adCampaignSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    requireStepUp(req);
    if (access.business.status !== "active") throw forbidden("Your business can't advertise right now.");
    if (access.business.verificationStatus !== "verified") throw forbidden("Only verified businesses can advertise. Request verification from your business profile.");
    const [cat] = access.business.categoryId ? await db.select().from(categories).where(eq(categories.id, access.business.categoryId)) : [];
    if (cat?.restricted) throw forbidden("Businesses in restricted categories can't run ads yet.");
    const policies = await db.select().from(countryPolicies).where(eq(countryPolicies.featureKey, "ads"));
    const blocked = req.body.countries.filter((c) => !evaluatePolicy(policies, c, "ads", null).allowed);
    if (blocked.length) throw invalid(`Ads aren't available in: ${blocked.join(", ")}.`, [{ path: "countries", message: "Not available" }]);
    const [v] = await db.select().from(videos).where(and(eq(videos.id, req.body.videoId), eq(videos.businessId, access.businessId))).limit(1);
    if (!v || v.status !== "published" || v.moderationStatus !== "approved" || v.visibility !== "public") throw invalid("Promote one of your published, public videos.", [{ path: "videoId", message: "Not eligible" }]);
    const budgetMinor = toMinor(req.body.budget, req.body.currency)!;
    const cpm = AD_CPM_MINOR[req.body.currency]!;
    if (budgetMinor < cpm * 4) throw invalid(`The minimum budget buys 4,000 impressions (${(cpm * 4 / 100).toFixed(2)} ${req.body.currency}).`, [{ path: "budget", message: "Too low" }]);
    const [c] = await db.insert(adCampaigns).values({
      businessId: access.businessId, createdBy: req.user!.id, name: req.body.name, objective: req.body.objective, videoId: v.id, currency: req.body.currency,
      budgetMinor, startAt: new Date(req.body.startAt), endAt: new Date(req.body.endAt), countries: req.body.countries, minAge: req.body.minAge,
    }).returning();
    await audit(db, req, { action: "ad.submitted", targetType: "ad", targetId: c!.id, businessId: access.businessId, metadata: { budgetMinor, currency: req.body.currency } });
    await notify(db, await staffIds(), { type: "ops.ad_review", title: `Ad to review: ${access.business.name}`, link: "/admin/ads", dedupeKey: `ad-review:${c!.id}` });
    return reply.status(201).send({ campaign: view(c!) });
  });

  for (const [path, from, to] of [["pause", "active", "paused"], ["resume", "paused", "active"]] as const) {
    app.post(`/ads/:id/${path}`, { schema: { tags: ["ads"], params: idParam } }, async (req) => {
      const [c] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, req.params.id)).limit(1);
      if (!c) throw notFound("Campaign");
      const access = await requireBusinessAccess(db, req, c.businessId, "campaigns.manage");
      if (to === "active" && access.business.status !== "active") throw forbidden("Your business can't advertise right now.");
      const [u] = await db.update(adCampaigns).set({ status: to }).where(and(eq(adCampaigns.id, c.id), eq(adCampaigns.status, from))).returning();
      if (!u) throw conflict(`Only ${from} campaigns can be ${path === "pause" ? "paused" : "resumed"}.`);
      await audit(db, req, { action: `ad.${to}`, targetType: "ad", targetId: c.id, businessId: c.businessId });
      return { campaign: view(u) };
    });
  }

  /** Click-through from a sponsored placement (counted once per viewer per day). */
  app.post("/ads/:id/click", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["ads"], params: idParam } }, async (req, reply) => {
    const u = req.user;
    if (!u) return reply.status(202).send({ ok: true });
    const day = today();
    const res = await db.update(adImpressions).set({ clicked: true })
      .where(and(eq(adImpressions.campaignId, req.params.id), eq(adImpressions.viewerKey, u.id), eq(adImpressions.day, day), eq(adImpressions.clicked, false))).returning();
    if (res.length) {
      await db.update(adCampaigns).set({ clicks: sql`${adCampaigns.clicks} + 1` }).where(eq(adCampaigns.id, req.params.id));
      await db.update(adDaily).set({ clicks: sql`${adDaily.clicks} + 1` }).where(and(eq(adDaily.campaignId, req.params.id), eq(adDaily.day, day)));
    }
    return reply.status(202).send({ ok: true });
  });

  // ───────────── Review (staff) ─────────────

  app.get("/admin/ads", { schema: { tags: ["ads"], querystring: z.object({ status: z.enum(["in_review", "active", "rejected"]).default("in_review") }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ c: adCampaigns, b: businesses, v: videos, poster: mediaAssets.posterAssetId }).from(adCampaigns)
      .innerJoin(businesses, eq(businesses.id, adCampaigns.businessId)).innerJoin(videos, eq(videos.id, adCampaigns.videoId)).innerJoin(mediaAssets, eq(mediaAssets.id, videos.mediaAssetId))
      .where(eq(adCampaigns.status, req.query.status)).orderBy(asc(adCampaigns.createdAt)).limit(100);
    return {
      data: rows.map(({ c, b, v, poster }) => ({
        ...view(c), business: { id: b.id, name: b.name, slug: b.slug, verificationStatus: b.verificationStatus },
        video: { id: v.id, caption: v.caption, posterUrl: poster ? mediaUrl(poster) : null, moderationStatus: v.moderationStatus },
      })),
    };
  });

  app.post("/admin/ads/:id/review", { schema: { tags: ["ads"], params: idParam, body: z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(500).default("") }) } }, async (req) => {
    const staff = requireStaff(req);
    const [c] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, req.params.id)).limit(1);
    if (!c) throw notFound("Campaign");
    if (c.status !== "in_review") throw conflict("This campaign isn't waiting for review.");
    if (req.body.decision === "reject" && req.body.note.length < 10) throw invalid("Tell the advertiser what to change.", [{ path: "note", message: "Required" }]);
    const status = req.body.decision === "approve" ? "active" : "rejected";
    await db.update(adCampaigns).set({ status, reviewNote: req.body.note || null, reviewedBy: staff.id, reviewedAt: new Date() }).where(eq(adCampaigns.id, c.id));
    await audit(db, req, { action: `ad.review_${req.body.decision}d`, targetType: "ad", targetId: c.id, businessId: c.businessId });
    await notify(db, [c.createdBy], {
      type: "business.ad_review", title: req.body.decision === "approve" ? `Your ad "${c.name}" was approved` : `Your ad "${c.name}" needs changes`,
      body: req.body.note || "It will start delivering on its start date.", link: `/studio/${c.businessId}/ads`, dedupeKey: `ad-reviewed:${c.id}`,
    });
    return { status };
  });

  // ───────────── Transparency ─────────────

  /** Public ad library: who advertised what, where and when. Delivery shown as ranges; no viewer data. */
  app.get("/ads/library", { schema: { tags: ["ads"], querystring: z.object({ country: z.string().length(2).optional(), q: z.string().trim().max(60).optional() }) } }, async (req) => {
    await settle(db);
    const since = new Date(Date.now() - 365 * 86_400_000);
    const rows = await db.select({ c: adCampaigns, b: businesses, v: videos, poster: mediaAssets.posterAssetId }).from(adCampaigns)
      .innerJoin(businesses, eq(businesses.id, adCampaigns.businessId)).innerJoin(videos, eq(videos.id, adCampaigns.videoId)).innerJoin(mediaAssets, eq(mediaAssets.id, videos.mediaAssetId))
      .where(and(inArray(adCampaigns.status, ["active", "paused", "completed"]), gt(adCampaigns.startAt, since),
        req.query.country ? sql`${req.query.country} = any(${adCampaigns.countries})` : undefined,
        req.query.q ? sql`${businesses.name} ilike ${`%${req.query.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`}` : undefined))
      .orderBy(desc(adCampaigns.startAt)).limit(100);
    const range = (n: number) => (n < 1000 ? "Under 1,000" : n < 10_000 ? "1,000–10,000" : n < 100_000 ? "10,000–100,000" : "100,000+");
    return {
      data: rows.map(({ c, b, v, poster }) => ({
        id: c.id, status: c.status === "paused" ? "active" : c.status, startAt: c.startAt, endAt: c.endAt, countries: c.countries, minAge: c.minAge, objective: c.objective,
        advertiser: { name: b.name, slug: b.slug, verified: b.verificationStatus === "verified" },
        creative: { videoId: v.id, caption: v.caption, posterUrl: poster ? mediaUrl(poster) : null },
        impressions: range(c.impressions),
      })),
    };
  });
};
