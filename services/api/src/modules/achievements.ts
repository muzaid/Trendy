/**
 * Expansion X4 — Achievements & Reputation, and VYBE Global Champions.
 * Achievements are computed from recorded activity (never bought), stored with their evidence, can expire,
 * and can be revoked by VYBE staff with a reason; holders appeal through the Support Center.
 * Champions lists only consented winners whose prizes were delivered, from verified businesses.
 */
import {
  achievementAwards, businessVerifications, businesses, categories, chainLinks, challengeChains, collaborations, communities, communityMembers, communityPosts,
  competitionEntries, competitions, fulfillmentCases, reviews, userProfiles, winnerPublications, type Db,
} from "@vybe/db";
import {
  ACHIEVEMENTS, ACHIEVEMENT_CODES, championsQuerySchema, championTitle, earnedAchievements, getCountry, reputation, revokeAchievementSchema,
  type AchievementCode, type AchievementSubject,
} from "@vybe/domain";
import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser } from "../lib/session";
import { requireStaff } from "./admin";
import type { ModulePlugin } from "./types";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;
const DAY = 86_400_000;
const n = sql<number>`count(*)::int`;

async function userFacts(db: Tx, userId: string, now: Date) {
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  const [[a], [b], chains, [r], [c], [p]] = await Promise.all([
    db.select({ n }).from(competitionEntries).where(and(eq(competitionEntries.userId, userId), eq(competitionEntries.status, "accepted"))),
    db.select({ n }).from(fulfillmentCases).where(and(eq(fulfillmentCases.winnerUserId, userId), eq(fulfillmentCases.kind, "prize"), inArray(fulfillmentCases.status, ["delivered", "closed"]))),
    db.select({ chainId: chainLinks.chainId, users: sql<number>`count(distinct ${chainLinks.userId})::int` }).from(chainLinks).innerJoin(challengeChains, eq(challengeChains.id, chainLinks.chainId))
      .where(and(eq(challengeChains.creatorUserId, userId), sql`${chainLinks.userId} <> ${userId}`)).groupBy(chainLinks.chainId),
    db.select({ n }).from(reviews).where(and(eq(reviews.userId, userId), eq(reviews.status, "visible"))),
    db.select({ n }).from(collaborations).where(and(eq(collaborations.creatorId, userId), eq(collaborations.status, "completed"))),
    db.select({ n }).from(communityPosts).where(and(eq(communityPosts.authorUserId, userId), isNotNull(communityPosts.parentId), eq(communityPosts.status, "visible"), eq(communityPosts.asBusiness, false), gte(communityPosts.createdAt, yearAgo))),
  ]);
  return {
    acceptedEntries: a?.n ?? 0, deliveredPrizes: b?.n ?? 0, chainsWith3Responders: chains.filter((x) => x.users >= 3).length,
    publishedReviews: r?.n ?? 0, completedCollaborations: c?.n ?? 0, communityRepliesLastYear: p?.n ?? 0,
  };
}

async function businessFacts(db: Tx, businessId: string, now: Date) {
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  const [[reg], [delivered], [overdue], comms] = await Promise.all([
    db.select({ id: businessVerifications.id }).from(businessVerifications).where(and(eq(businessVerifications.businessId, businessId), eq(businessVerifications.level, "registration"), eq(businessVerifications.status, "verified"))).limit(1),
    db.select({ n }).from(fulfillmentCases).where(and(eq(fulfillmentCases.businessId, businessId), eq(fulfillmentCases.kind, "prize"), inArray(fulfillmentCases.status, ["delivered", "closed"]), gte(fulfillmentCases.createdAt, yearAgo))),
    db.select({ n }).from(fulfillmentCases).where(and(eq(fulfillmentCases.businessId, businessId), isNotNull(fulfillmentCases.overdueSince), gte(fulfillmentCases.createdAt, yearAgo))),
    db.select({ members: sql<number>`(select count(*)::int from ${communityMembers} m where m.community_id = "communities"."id" and m.banned_at is null)` }).from(communities)
      .where(and(eq(communities.businessId, businessId), eq(communities.status, "active"))),
  ]);
  return {
    registrationVerified: !!reg, deliveredPrizesLastYear: delivered?.n ?? 0, overduePrizesLastYear: overdue?.n ?? 0,
    largestCommunityMembers: Math.max(0, ...comms.map((c) => c.members)),
  };
}

/**
 * Award what the facts support. New awards get their evidence; achievements with an expiry are extended while still
 * earned. Revoked awards are never re-awarded automatically. Idempotent.
 */
export async function syncAchievements(db: Tx, subject: AchievementSubject, id: string, now = new Date()) {
  const earned = subject === "user" ? earnedAchievements("user", await userFacts(db, id, now)) : earnedAchievements("business", await businessFacts(db, id, now));
  const existing = await db.select().from(achievementAwards).where(and(eq(achievementAwards.subjectType, subject), eq(achievementAwards.subjectId, id)));
  const fresh: AchievementCode[] = [];
  for (const e of earned) {
    const def = ACHIEVEMENTS[e.code];
    const expiresAt = def.expiresDays ? new Date(now.getTime() + def.expiresDays * DAY) : null;
    const row = existing.find((x) => x.code === e.code);
    if (row?.revokedAt) continue;
    if (!row) {
      const [ins] = await db.insert(achievementAwards).values({ subjectType: subject, subjectId: id, code: e.code, evidence: e.evidence, awardedAt: now, expiresAt }).onConflictDoNothing().returning();
      if (ins) fresh.push(e.code);
    } else if (def.expiresDays) {
      const wasExpired = !!row.expiresAt && row.expiresAt <= now;
      await db.update(achievementAwards).set({ evidence: e.evidence, expiresAt, ...(wasExpired ? { awardedAt: now } : {}) }).where(eq(achievementAwards.id, row.id));
      if (wasExpired) fresh.push(e.code);
    }
  }
  if (fresh.length && subject === "user") {
    await notify(db, [id], { type: "social.achievement", title: fresh.length === 1 ? `Achievement unlocked: ${ACHIEVEMENTS[fresh[0]!].label}` : `${fresh.length} achievements unlocked`, link: "/me/achievements", dedupeKey: `ach:${id}:${fresh.join(",")}:${now.toISOString().slice(0, 10)}` });
  }
}

async function listFor(db: Tx, subject: AchievementSubject, id: string, now = new Date()) {
  const rows = await db.select().from(achievementAwards).where(and(eq(achievementAwards.subjectType, subject), eq(achievementAwards.subjectId, id)));
  const active = rows.filter((r) => !r.revokedAt && (!r.expiresAt || r.expiresAt > now));
  const rep = reputation(active.map((r) => r.code as AchievementCode));
  return { rows, active, rep };
}

const dto = (r: typeof achievementAwards.$inferSelect, now: Date) => {
  const def = ACHIEVEMENTS[r.code as AchievementCode];
  return {
    id: r.id, code: r.code, label: def?.label ?? r.code, criterion: def?.criterion ?? "", points: def?.points ?? 0, awardedAt: r.awardedAt, expiresAt: r.expiresAt,
    state: r.revokedAt ? "revoked" : r.expiresAt && r.expiresAt <= now ? "expired" : "active",
  };
};

export const achievementRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/me/achievements", { schema: { tags: ["achievements"] } }, async (req) => {
    const user = requireUser(req);
    await requireFlag(db, "achievements", req.user);
    const now = new Date();
    await syncAchievements(db, "user", user.id, now);
    const { rows, rep } = await listFor(db, "user", user.id, now);
    return {
      reputation: rep,
      achievements: rows.map((r) => ({ ...dto(r, now), evidence: r.evidence, revokeReason: r.revokeReason })),
      available: ACHIEVEMENT_CODES.filter((c) => ACHIEVEMENTS[c].subject === "user" && !rows.some((r) => r.code === c)).map((c) => ({ code: c, label: ACHIEVEMENTS[c].label, criterion: ACHIEVEMENTS[c].criterion, points: ACHIEVEMENTS[c].points })),
      note: "Achievements come only from what you do on VYBE. They can't be bought, and ads or paid plans never count.",
    };
  });

  app.get("/users/:handle/achievements", { schema: { tags: ["achievements"], params: z.object({ handle: z.string().min(1).max(40) }) } }, async (req) => {
    const [p] = await db.select().from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${req.params.handle.toLowerCase()}`);
    if (!p || p.privateAccount) throw notFound("Profile");
    const now = new Date();
    const { active, rep } = await listFor(db, "user", p.userId, now);
    return { reputation: rep, achievements: active.map((r) => dto(r, now)) };
  });

  app.get("/businesses/:id/achievements", { schema: { tags: ["achievements"], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const [b] = await db.select().from(businesses).where(eq(businesses.id, req.params.id));
    if (!b || b.status !== "active") throw notFound("Business");
    const now = new Date();
    const team = req.user ? await requireBusinessAccess(db, req, b.id).then(() => true).catch(() => false) : false;
    if (team) await syncAchievements(db, "business", b.id, now);
    const { rows, active, rep } = await listFor(db, "business", b.id, now);
    return {
      reputation: rep,
      achievements: (team ? rows : active).map((r) => ({ ...dto(r, now), ...(team ? { revokeReason: r.revokeReason, evidence: r.evidence } : {}) })),
      available: team ? ACHIEVEMENT_CODES.filter((c) => ACHIEVEMENTS[c].subject === "business" && !rows.some((r) => r.code === c)).map((c) => ({ code: c, label: ACHIEVEMENTS[c].label, criterion: ACHIEVEMENTS[c].criterion, points: ACHIEVEMENTS[c].points })) : undefined,
    };
  });

  // ───────────── Staff ─────────────

  app.get("/admin/achievements", { schema: { tags: ["admin"], querystring: z.object({ code: z.string().max(40).optional(), state: z.enum(["active", "revoked", "all"]).default("active") }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select().from(achievementAwards)
      .where(and(req.query.code ? eq(achievementAwards.code, req.query.code) : undefined, req.query.state === "revoked" ? isNotNull(achievementAwards.revokedAt) : req.query.state === "active" ? isNull(achievementAwards.revokedAt) : undefined))
      .orderBy(desc(achievementAwards.awardedAt)).limit(200);
    const userIds = rows.filter((r) => r.subjectType === "user").map((r) => r.subjectId);
    const bizIds = rows.filter((r) => r.subjectType === "business").map((r) => r.subjectId);
    const [profiles, bizs] = await Promise.all([
      userIds.length ? db.select({ id: userProfiles.userId, handle: userProfiles.handle }).from(userProfiles).where(inArray(userProfiles.userId, userIds)) : Promise.resolve([]),
      bizIds.length ? db.select({ id: businesses.id, name: businesses.name }).from(businesses).where(inArray(businesses.id, bizIds)) : Promise.resolve([]),
    ]);
    const now = new Date();
    return {
      data: rows.map((r) => ({
        ...dto(r, now), subjectType: r.subjectType, subject: r.subjectType === "user" ? `@${profiles.find((p) => p.id === r.subjectId)?.handle ?? "?"}` : bizs.find((b) => b.id === r.subjectId)?.name ?? "?",
        evidence: r.evidence, revokeReason: r.revokeReason,
      })),
    };
  });

  app.post("/admin/achievements/:id/revoke", { schema: { tags: ["admin"], params: z.object({ id: z.string().uuid() }), body: revokeAchievementSchema } }, async (req) => {
    const staff = requireStaff(req);
    const [r] = await db.update(achievementAwards).set({ revokedAt: new Date(), revokedBy: staff.id, revokeReason: req.body.reason })
      .where(and(eq(achievementAwards.id, req.params.id), isNull(achievementAwards.revokedAt))).returning();
    if (!r) throw conflict("This achievement is already revoked or doesn't exist.");
    await audit(db, req, { action: "achievement.revoked", targetType: "achievement", targetId: r.id, metadata: { code: r.code, reason: req.body.reason } });
    if (r.subjectType === "user") await notify(db, [r.subjectId], { type: "social.achievement_revoked", title: `Your “${ACHIEVEMENTS[r.code as AchievementCode]?.label ?? r.code}” achievement was removed`, body: `${req.body.reason} You can appeal through Support.`, link: "/me/achievements", dedupeKey: `ach-revoke:${r.id}` });
    return { state: "revoked" };
  });

  app.post("/admin/achievements/:id/restore", { schema: { tags: ["admin"], params: z.object({ id: z.string().uuid() }), body: z.object({ note: z.string().trim().min(5).max(500) }) } }, async (req) => {
    requireStaff(req);
    const [r] = await db.update(achievementAwards).set({ revokedAt: null, revokedBy: null, revokeReason: null }).where(and(eq(achievementAwards.id, req.params.id), isNotNull(achievementAwards.revokedAt))).returning();
    if (!r) throw notFound("Revoked achievement");
    await audit(db, req, { action: "achievement.restored", targetType: "achievement", targetId: r.id, metadata: { code: r.code, note: req.body.note } });
    return { state: "active" };
  });

  // ───────────── Global Champions ─────────────

  app.get("/champions", { schema: { tags: ["champions"], querystring: championsQuerySchema } }, async (req) => {
    await requireFlag(db, "champions", req.user);
    const q = req.query;
    const conds = [
      eq(winnerPublications.consent, true), inArray(fulfillmentCases.status, ["delivered", "closed"]), eq(businesses.status, "active"), eq(businesses.verificationStatus, "verified"),
      q.year ? sql`extract(year from ${winnerPublications.publicationStart}) = ${q.year}` : undefined,
      q.country ? and(eq(winnerPublications.countryCode, q.country), inArray(winnerPublications.locationLevel, ["country", "region"])) : undefined,
      q.category ? eq(categories.slug, q.category) : undefined,
    ];
    const rows = await db.select({ p: winnerPublications, comp: competitions, b: businesses, profile: userProfiles }).from(winnerPublications)
      .innerJoin(fulfillmentCases, eq(fulfillmentCases.id, winnerPublications.caseId))
      .innerJoin(competitions, eq(competitions.id, winnerPublications.competitionId))
      .innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .innerJoin(userProfiles, eq(userProfiles.userId, winnerPublications.userId))
      .leftJoin(categories, eq(categories.id, businesses.categoryId))
      .where(and(...conds)).orderBy(desc(winnerPublications.publicationStart)).limit(2000);
    const byUser = new Map<string, typeof rows>();
    for (const r of rows) byUser.set(r.p.userId, [...(byUser.get(r.p.userId) ?? []), r]);
    const champions = [...byUser.values()].map((list) => {
      const latest = list[0]!;
      return {
        displayName: latest.p.displayNameSnapshot,
        // Handle only for public profiles; location only at the level the winner chose.
        handle: latest.profile.privateAccount ? null : latest.profile.handle,
        avatarUrl: latest.profile.privateAccount ? null : latest.profile.avatarUrl,
        country: latest.p.locationLevel === "none" ? null : getCountry(latest.p.countryCode)?.name ?? latest.p.countryCode,
        wins: list.length, title: championTitle(list.length),
        recent: list.slice(0, 3).map((r) => ({ competition: { id: r.comp.id, title: r.comp.title }, business: { name: r.b.name, slug: r.b.slug }, rank: r.p.rank, at: r.p.publicationStart })),
      };
    }).sort((a, b) => b.wins - a.wins || +b.recent[0]!.at - +a.recent[0]!.at).slice(0, 60);

    // Recognized businesses: verified, with an active Reliable sponsor achievement.
    const now = new Date();
    const recognized = await db.select({ b: businesses, a: achievementAwards }).from(achievementAwards).innerJoin(businesses, eq(businesses.id, achievementAwards.subjectId))
      .where(and(eq(achievementAwards.subjectType, "business"), eq(achievementAwards.code, "reliable_sponsor"), isNull(achievementAwards.revokedAt), sql`(${achievementAwards.expiresAt} is null or ${achievementAwards.expiresAt} > ${now})`,
        eq(businesses.status, "active"), eq(businesses.verificationStatus, "verified"), q.country ? eq(businesses.country, q.country) : undefined)).limit(30);
    const delivered = recognized.length ? await db.select({ businessId: fulfillmentCases.businessId, n }).from(fulfillmentCases)
      .where(and(inArray(fulfillmentCases.businessId, recognized.map((r) => r.b.id)), eq(fulfillmentCases.kind, "prize"), inArray(fulfillmentCases.status, ["delivered", "closed"]))).groupBy(fulfillmentCases.businessId) : [];
    return {
      champions,
      businesses: recognized.map(({ b, a }) => ({ name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: true, prizesDelivered: delivered.find((d) => d.businessId === b.id)?.n ?? 0, since: a.awardedAt })),
      rules: "Champions are winners who agreed to be named, whose prizes were delivered, in competitions run by verified businesses. Nobody can pay to appear here.",
    };
  });

};
