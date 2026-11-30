/**
 * Business Growth Score, Business Passport and verified reviews (X2).
 * - Growth Score: explainable factors from real activity; ads and paid promotion are never inputs.
 * - Passport: the public business page's extra sections; the business hides what it doesn't want shown
 *   (verification is always shown).
 * - Reviews: only from a completed booking or a used loyalty reward, one per interaction, moderated and reportable.
 */
import {
  bookings, businessFollows, businessFulfillmentMetrics, businessScoreSnapshots, businessVerifications, businesses, competitionAwards, competitionEntries, competitions,
  conversations, enforcementActions, loyaltyMembers, loyaltyPrograms, loyaltyRedemptions, loyaltyRewards, moderationCases, products, reviews, supportCaseEvents,
  supportCases, userProfiles, videoMetricsDaily, videos, type Db,
} from "@vybe/db";
import {
  activeLevels, computeGrowthScore, PASSPORT_SECTION_INFO, PASSPORT_SECTIONS, passportSettingsSchema, REVIEW_WINDOW_DAYS, reviewReplySchema, reviewSchema,
  type GrowthInputs, type PassportSection,
} from "@vybe/domain";
import { and, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, notFound } from "../lib/errors";
import { isEnabled, requireFlag } from "../lib/flags";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser } from "../lib/session";
import { isPublic, loadProducts, publicProduct } from "./catalog/service";
import type { ModulePlugin } from "./types";
import { publicVerifications } from "./verification";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;
type Q = Pick<Db, "select">;

/** Gather the Growth Score inputs from real activity. */
export async function growthInputs(db: Q, businessId: string, now = new Date()): Promise<GrowthInputs> {
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (!b) throw notFound("Business");
  const since28 = new Date(now.getTime() - 28 * DAY).toISOString().slice(0, 10);
  const [weeks] = await db.select({ n: sql<number>`count(distinct floor(extract(epoch from (${now} - ${videos.publishedAt})) / 604800))::int` }).from(videos)
    .where(and(eq(videos.businessId, businessId), eq(videos.status, "published"), gte(videos.publishedAt, new Date(now.getTime() - 56 * DAY))));
  const [eng] = await db.select({
    views: sql<number>`coalesce(sum(${videoMetricsDaily.views}), 0)::int`,
    interactions: sql<number>`coalesce(sum(${videoMetricsDaily.likes} + ${videoMetricsDaily.comments} + ${videoMetricsDaily.saves} + ${videoMetricsDaily.shares}), 0)::int`,
  }).from(videoMetricsDaily).innerJoin(videos, eq(videos.id, videoMetricsDaily.videoId)).where(and(eq(videos.businessId, businessId), gte(videoMetricsDaily.day, since28)));
  const [conv] = await db.select({
    total: sql<number>`count(*)::int`,
    fast: sql<number>`count(*) filter (where ${conversations.firstResponseAt} is not null and ${conversations.firstResponseAt} - ${conversations.createdAt} <= interval '24 hours')::int`,
  }).from(conversations).where(and(eq(conversations.businessId, businessId), gte(conversations.createdAt, new Date(now.getTime() - 30 * DAY))));
  const cases = await db.select({ c: supportCases }).from(supportCases).where(and(eq(supportCases.businessId, businessId), eq(supportCases.responsibility, "business"), gte(supportCases.createdAt, new Date(now.getTime() - 90 * DAY))));
  let due = 0, onTime = 0;
  for (const { c } of cases) {
    const [first] = await db.select({ at: supportCaseEvents.createdAt }).from(supportCaseEvents).where(and(eq(supportCaseEvents.caseId, c.id), eq(supportCaseEvents.actorSide, "business"))).orderBy(supportCaseEvents.createdAt).limit(1);
    if (!first && (!c.respondBy || c.respondBy > now)) continue; // not due yet
    due++;
    if (first && c.respondBy && first.at <= c.respondBy) onTime++;
  }
  const [fm] = await db.select().from(businessFulfillmentMetrics).where(eq(businessFulfillmentMetrics.businessId, businessId));
  const levels = activeLevels(await db.select().from(businessVerifications).where(eq(businessVerifications.businessId, businessId)), now);
  const [enf] = await db.select({ n: sql<number>`count(*)::int` }).from(enforcementActions).where(and(
    eq(enforcementActions.subjectBusinessId, businessId), isNull(enforcementActions.reversedAt), ne(enforcementActions.action, "dismiss"), gte(enforcementActions.decidedAt, new Date(now.getTime() - 90 * DAY))));
  return {
    profile: { logo: !!b.logoUrl, cover: !!b.coverUrl, description: !!b.description && b.description.length >= 40, website: !!b.websiteUrl, contactEmail: !!b.contactEmail, category: !!b.categoryId, timeZone: !!b.timeZone },
    weeksWithPosts: Math.min(8, weeks?.n ?? 0),
    engagement: { views: eng?.views ?? 0, interactions: eng?.interactions ?? 0 },
    response: { conversations: conv?.total ?? 0, answeredWithin24h: conv?.fast ?? 0, supportCasesDue: due, supportCasesOnTime: onTime },
    campaigns: { prizesDue: fm?.dueCases ?? 0, prizesOnTime: fm?.onTime ?? 0, openDisputes: fm?.openDisputes ?? 0 },
    trust: { activeVerificationLevels: levels.size, openEnforcements: (enf?.n ?? 0) + (b.status === "active" ? 0 : 1) },
  };
}

/** One snapshot per business per day (a few businesses per tick, so it never blocks). */
export async function tickGrowth(db: Db, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const todo = await db.select({ id: businesses.id }).from(businesses)
    .where(and(eq(businesses.status, "active"), sql`not exists (select 1 from ${businessScoreSnapshots} s where s.business_id = "businesses"."id" and s.day = ${day})`)).limit(20);
  for (const { id } of todo) {
    const r = computeGrowthScore(await growthInputs(db, id, now));
    await db.insert(businessScoreSnapshots).values({ businessId: id, day, score: r.score, factors: r.factors.filter((f) => f.score !== null).map((f) => ({ key: f.key, score: f.score!, weight: f.weight })) }).onConflictDoNothing();
  }
  return { snapshots: todo.length };
}

export const passportRoutes: ModulePlugin = async (app, { db, services }) => {
  // ───────────── Growth Score ─────────────

  app.get("/businesses/:id/growth-score", { schema: { tags: ["growth"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "analytics.view");
    await requireFlag(db, "growth_score", req.user);
    const result = computeGrowthScore(await growthInputs(db, a.businessId));
    const history = await db.select().from(businessScoreSnapshots).where(and(eq(businessScoreSnapshots.businessId, a.businessId), gte(businessScoreSnapshots.day, new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10)))).orderBy(businessScoreSnapshots.day);
    return { ...result, history: history.map((h) => ({ day: h.day, score: h.score })) };
  });

  // ───────────── Business Passport ─────────────

  app.get("/businesses/:slug/passport", { schema: { tags: ["passport"], params: z.object({ slug: z.string().min(1).max(80) }) } }, async (req) => {
    await requireFlag(db, "business_passport", req.user ?? null);
    const [b] = await db.select().from(businesses).where(sql`lower(${businesses.slug}) = ${req.params.slug.toLowerCase()}`);
    if (!b || b.status === "closed" || b.status === "suspended") throw notFound("Business");
    const hidden = new Set(b.passportHidden as PassportSection[]);
    const show = (s: PassportSection) => !hidden.has(s) || !PASSPORT_SECTION_INFO[s].hideable;
    const sections: Record<string, unknown> = {};

    if (show("verification")) sections.verification = await publicVerifications(db, b.id);
    if (show("reviews") && (await isEnabled(db, "reviews", req.user ?? null))) sections.reviews = await reviewSummary(b.id);
    if (show("awards")) {
      const [s] = await db.select({ finished: sql<number>`count(*) filter (where ${competitions.status} = 'finalized')::int` }).from(competitions).where(eq(competitions.businessId, b.id));
      const [w] = await db.select({ n: sql<number>`count(*)::int` }).from(competitionAwards).innerJoin(competitions, eq(competitions.id, competitionAwards.competitionId)).where(and(eq(competitions.businessId, b.id), eq(competitionAwards.kind, "prize")));
      sections.awards = { competitionsFinished: s?.finished ?? 0, prizesAwarded: w?.n ?? 0 };
    }
    if (show("milestones")) {
      const [firstVideo] = await db.select({ at: videos.publishedAt }).from(videos).where(and(eq(videos.businessId, b.id), eq(videos.status, "published"))).orderBy(videos.publishedAt).limit(1);
      const [firstComp] = await db.select({ at: competitions.endAt }).from(competitions).where(and(eq(competitions.businessId, b.id), eq(competitions.status, "finalized"))).orderBy(competitions.endAt).limit(1);
      const [f] = await db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(eq(businessFollows.businessId, b.id));
      const followers = f?.n ?? 0;
      sections.milestones = [
        { key: "joined", label: "Joined VYBE", at: b.createdAt },
        ...(firstVideo?.at ? [{ key: "first_video", label: "First video", at: firstVideo.at }] : []),
        ...(firstComp?.at ? [{ key: "first_competition", label: "First competition completed", at: firstComp.at }] : []),
        ...[1000, 100].filter((n) => followers >= n).slice(0, 1).map((n) => ({ key: `followers_${n}`, label: `${n.toLocaleString("en")}+ followers`, at: null })),
      ];
    }
    if (show("loyalty") && (await isEnabled(db, "loyalty", req.user ?? null))) {
      const [p] = await db.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.businessId, b.id), eq(loyaltyPrograms.status, "active")));
      if (p) {
        const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(loyaltyRewards).where(and(eq(loyaltyRewards.businessId, b.id), eq(loyaltyRewards.active, true)));
        sections.loyalty = { name: p.name, pointsPerVisit: p.pointsPerVisit, pointsPerBooking: p.pointsPerBooking, rewards: r?.n ?? 0 };
      }
    }
    if (show("catalog")) {
      const ids = (await db.select({ id: products.id }).from(products).where(and(eq(products.businessId, b.id), eq(products.status, "active"), eq(products.policyStatus, "approved"))).orderBy(desc(products.updatedAt)).limit(4)).map((r) => r.id);
      sections.catalog = (await loadProducts(db, ids, req.user?.country ?? null)).filter((p) => isPublic(p as never, b.status)).map(publicProduct);
    }
    if (show("campaigns")) {
      const rows = await db.select({ id: competitions.id, title: competitions.title, endAt: competitions.endAt, entries: sql<number>`(select count(*)::int from ${competitionEntries} e where e.competition_id = "competitions"."id" and e.status = 'accepted')` })
        .from(competitions).where(and(eq(competitions.businessId, b.id), eq(competitions.status, "finalized"))).orderBy(desc(competitions.endAt)).limit(5);
      sections.campaigns = rows;
    }
    const isMember = req.user ? !!(await requireBusinessAccess(db, req, b.id).catch(() => null)) : false;
    return { businessId: b.id, sections, hidden: isMember ? [...hidden] : undefined };
  });

  app.put("/businesses/:id/passport", { schema: { tags: ["passport"], params: idParam, body: passportSettingsSchema } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "business.profile.edit");
    const hidden = [...new Set(req.body.hidden)];
    await db.update(businesses).set({ passportHidden: hidden }).where(eq(businesses.id, a.businessId));
    await audit(db, req, { action: "business.passport_updated", targetType: "business", targetId: a.businessId, businessId: a.businessId, metadata: { hidden } });
    return { hidden, sections: PASSPORT_SECTIONS.map((s) => ({ key: s, ...PASSPORT_SECTION_INFO[s], visible: !hidden.includes(s) })) };
  });

  // ───────────── Reviews ─────────────

  async function reviewSummary(businessId: string) {
    const [s] = await db.select({ count: sql<number>`count(*)::int`, avg: sql<number>`coalesce(avg(${reviews.rating}), 0)::float`,
      dist: sql<number[]>`array[count(*) filter (where ${reviews.rating}=1), count(*) filter (where ${reviews.rating}=2), count(*) filter (where ${reviews.rating}=3), count(*) filter (where ${reviews.rating}=4), count(*) filter (where ${reviews.rating}=5)]::int[]` })
      .from(reviews).where(and(eq(reviews.businessId, businessId), eq(reviews.status, "visible")));
    return { count: s?.count ?? 0, average: s?.count ? Math.round((s.avg ?? 0) * 10) / 10 : null, distribution: s?.dist ?? [0, 0, 0, 0, 0], latest: (await listReviews(businessId, 3)).data };
  }

  async function listReviews(businessId: string, limit: number, before?: string) {
    const rows = await db.select({ r: reviews, name: userProfiles.displayName, handle: userProfiles.handle }).from(reviews).innerJoin(userProfiles, eq(userProfiles.userId, reviews.userId))
      .where(and(eq(reviews.businessId, businessId), eq(reviews.status, "visible"), before ? lt(reviews.createdAt, new Date(before)) : undefined))
      .orderBy(desc(reviews.createdAt)).limit(limit + 1);
    return {
      data: rows.slice(0, limit).map(({ r, name, handle }) => ({
        id: r.id, rating: r.rating, body: r.body, createdAt: r.createdAt, author: { name, handle },
        verified: r.basisType === "booking" ? "Verified booking" : "Verified reward", businessReply: r.businessReply, repliedAt: r.repliedAt,
      })),
      nextBefore: rows.length > limit ? rows[limit - 1]!.r.createdAt.toISOString() : null,
    };
  }

  app.get("/businesses/:id/reviews", { schema: { tags: ["reviews"], params: idParam, querystring: z.object({ before: z.string().datetime().optional() }) } }, async (req) => {
    await requireFlag(db, "reviews", req.user ?? null);
    return listReviews(req.params.id, 20, req.query.before);
  });

  /** Interactions the signed-in person can still review. */
  app.get("/me/reviewable", { schema: { tags: ["reviews"] } }, async (req) => {
    const user = requireUser(req);
    const since = new Date(Date.now() - REVIEW_WINDOW_DAYS * DAY);
    const bks = await db.select({ id: bookings.id, at: bookings.completedAt, title: products.title, business: businesses.name, businessId: businesses.id }).from(bookings)
      .innerJoin(products, eq(products.id, bookings.productId)).innerJoin(businesses, eq(businesses.id, bookings.businessId))
      .where(and(eq(bookings.customerId, user.id), eq(bookings.status, "completed"), gte(bookings.completedAt, since),
        sql`not exists (select 1 from ${reviews} r where r.basis_type = 'booking' and r.basis_id = ${bookings.id})`));
    const reds = await db.select({ id: loyaltyRedemptions.id, at: loyaltyRedemptions.usedAt, title: loyaltyRewards.title, business: businesses.name, businessId: businesses.id }).from(loyaltyRedemptions)
      .innerJoin(loyaltyMembers, eq(loyaltyMembers.id, loyaltyRedemptions.memberId)).innerJoin(loyaltyRewards, eq(loyaltyRewards.id, loyaltyRedemptions.rewardId)).innerJoin(businesses, eq(businesses.id, loyaltyRedemptions.businessId))
      .where(and(eq(loyaltyMembers.userId, user.id), eq(loyaltyRedemptions.status, "used"), gte(loyaltyRedemptions.usedAt, since),
        sql`not exists (select 1 from ${reviews} r where r.basis_type = 'loyalty_redemption' and r.basis_id = ${loyaltyRedemptions.id})`));
    return {
      data: [
        ...bks.map((b) => ({ basisType: "booking" as const, basisId: b.id, label: b.title, business: { id: b.businessId, name: b.business }, at: b.at })),
        ...reds.map((r) => ({ basisType: "loyalty_redemption" as const, basisId: r.id, label: r.title, business: { id: r.businessId, name: r.business }, at: r.at })),
      ],
    };
  });

  app.post("/reviews", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["reviews"], body: reviewSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "reviews", req.user);
    const { basisType, basisId, rating, body } = req.body;
    const since = new Date(Date.now() - REVIEW_WINDOW_DAYS * DAY);
    let businessId: string | null = null;
    if (basisType === "booking") {
      const [b] = await db.select().from(bookings).where(and(eq(bookings.id, basisId), eq(bookings.customerId, user.id)));
      if (!b) throw notFound("Booking");
      if (b.status !== "completed" || !b.completedAt) throw conflict("You can review a booking after it's completed.");
      if (b.completedAt < since) throw conflict(`Reviews are possible for ${REVIEW_WINDOW_DAYS} days after a visit.`);
      businessId = b.businessId;
    } else {
      const [r] = await db.select({ r: loyaltyRedemptions, userId: loyaltyMembers.userId }).from(loyaltyRedemptions).innerJoin(loyaltyMembers, eq(loyaltyMembers.id, loyaltyRedemptions.memberId)).where(eq(loyaltyRedemptions.id, basisId));
      if (!r || r.userId !== user.id) throw notFound("Reward");
      if (r.r.status !== "used" || !r.r.usedAt) throw conflict("You can review after the business accepts your reward.");
      if (r.r.usedAt < since) throw conflict(`Reviews are possible for ${REVIEW_WINDOW_DAYS} days after a visit.`);
      businessId = r.r.businessId;
    }
    const verdict = body ? await services.moderation.reviewText(body) : { status: "approved" as const, provider: "none" };
    if (verdict.status === "rejected") throw conflict("This review can't be posted because it breaks our community guidelines.");
    const [row] = await db.insert(reviews).values({ businessId: businessId!, userId: user.id, rating, body, basisType, basisId, status: verdict.status === "flagged" ? "held" : "visible" })
      .onConflictDoNothing().returning();
    if (!row) throw conflict("You've already reviewed this.");
    if (row.status === "held") await db.insert(moderationCases).values({ targetType: "review", targetId: row.id, source: "automated", reason: verdict.reason ?? "flagged" });
    const owners = await db.select({ owner: businesses.ownerUserId, name: businesses.name }).from(businesses).where(eq(businesses.id, businessId!));
    if (row.status === "visible") await notify(db, [owners[0]!.owner], { type: "business.review", title: `New ${rating}★ review`, body: body.slice(0, 120) || undefined, link: `/studio/${businessId}/reviews`, dedupeKey: `review:${row.id}` });
    return reply.status(201).send({ review: { id: row.id, status: row.status, note: row.status === "held" ? "Your review will appear after a quick check." : undefined } });
  });

  app.delete("/reviews/:id", { schema: { tags: ["reviews"], params: idParam } }, async (req, reply) => {
    const user = requireUser(req);
    const [r] = await db.delete(reviews).where(and(eq(reviews.id, req.params.id), eq(reviews.userId, user.id))).returning();
    if (!r) throw notFound("Review");
    return reply.status(204).send();
  });

  app.post("/reviews/:id/reply", { schema: { tags: ["reviews"], params: idParam, body: reviewReplySchema } }, async (req) => {
    const [r] = await db.select().from(reviews).where(eq(reviews.id, req.params.id));
    if (!r) throw notFound("Review");
    const a = await requireBusinessAccess(db, req, r.businessId);
    if (!a.permissions.has("inbox.reply") && !a.permissions.has("business.profile.edit")) throw forbidden();
    const verdict = await services.moderation.reviewText(req.body.reply);
    if (verdict.status !== "approved") throw conflict("This reply can't be posted. Keep it factual and respectful.");
    await db.update(reviews).set({ businessReply: req.body.reply, repliedAt: new Date() }).where(eq(reviews.id, r.id));
    await audit(db, req, { action: "review.replied", targetType: "review", targetId: r.id, businessId: r.businessId });
    await notify(db, [r.userId], { type: "message.review_reply", title: "The business replied to your review", link: "/me/reviews", dedupeKey: `review:${r.id}:reply` });
    return { ok: true };
  });

  /** Studio: all reviews including held ones (so the business knows what's pending). */
  app.get("/businesses/:id/reviews/manage", { schema: { tags: ["reviews"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id);
    if (!a.permissions.has("inbox.reply") && !a.permissions.has("business.profile.edit")) throw forbidden();
    const rows = await db.select({ r: reviews, name: userProfiles.displayName }).from(reviews).innerJoin(userProfiles, eq(userProfiles.userId, reviews.userId))
      .where(and(eq(reviews.businessId, a.businessId), inArray(reviews.status, ["visible", "held"]))).orderBy(desc(reviews.createdAt)).limit(200);
    return { data: rows.map(({ r, name }) => ({ id: r.id, rating: r.rating, body: r.body, status: r.status, author: name, createdAt: r.createdAt, businessReply: r.businessReply, verified: r.basisType === "booking" ? "Verified booking" : "Verified reward" })), summary: await reviewSummary(a.businessId) };
  });

  app.get("/me/reviews", { schema: { tags: ["reviews"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ r: reviews, business: businesses.name, slug: businesses.slug }).from(reviews).innerJoin(businesses, eq(businesses.id, reviews.businessId))
      .where(eq(reviews.userId, user.id)).orderBy(desc(reviews.createdAt));
    return { data: rows.map(({ r, business, slug }) => ({ id: r.id, rating: r.rating, body: r.body, status: r.status, business: { name: business, slug }, businessReply: r.businessReply, createdAt: r.createdAt })) };
  });
};
