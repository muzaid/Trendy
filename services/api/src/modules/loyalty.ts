/**
 * Loyalty & rewards (X2). Points are entries in the shared ledger (ledger "loyalty_points", account = customer,
 * scope = business), so every balance is a sum and every posting is idempotent. Customers join explicitly and accept
 * the business's terms. Staff issue points at the counter (with per-issue and daily limits) and mark reward codes used once.
 * Points have no cash value on VYBE.
 */
import {
  bookings, businessMembers, businesses, ledgerEntries, loyaltyMembers, loyaltyPrograms, loyaltyRedemptions, loyaltyRewards, userProfiles, users, type Db,
} from "@vybe/db";
import {
  effectivePermissions, loyaltyIssueSchema, loyaltyJoinSchema, loyaltyProgramSchema, loyaltyRedeemSchema, loyaltyRewardSchema, tierFor, tierRank,
  type PermissionOverrides,
} from "@vybe/domain";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { balances, debitIfCovered, post } from "../lib/ledger";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import { touchContact } from "./crm";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const code = (prefix: string, n = 8) => prefix + Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const EARN_KINDS = ["visit", "purchase", "goodwill", "booking", "birthday"];
type Q = Pick<Db, "select">;

const isCounterStaff = (perms: Set<string>) => perms.has("inbox.reply") || perms.has("fulfillment.manage") || perms.has("campaigns.manage");

async function lifetimePoints(db: Q, userId: string, businessId: string) {
  const [r] = await db.select({ n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` }).from(ledgerEntries).where(and(
    eq(ledgerEntries.ledger, "loyalty_points"), eq(ledgerEntries.accountType, "user"), eq(ledgerEntries.accountId, userId), eq(ledgerEntries.scopeId, businessId),
    gt(ledgerEntries.amount, 0), inArray(ledgerEntries.kind, EARN_KINDS),
  ));
  return Number(r?.n ?? 0);
}
const pointsOf = async (db: Q, userId: string, businessId: string) => (await balances(db as Db, "loyalty_points", "user", userId, businessId)).PTS?.available ?? 0;

/** Points for a completed booking, if the customer is a member and the program awards them. Idempotent per booking. */
export async function awardBookingPoints(db: Db, b: typeof bookings.$inferSelect) {
  const [program] = await db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.businessId, b.businessId));
  if (!program || program.status !== "active" || program.pointsPerBooking <= 0) return;
  const [m] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, b.businessId), eq(loyaltyMembers.userId, b.customerId), isNull(loyaltyMembers.leftAt)));
  if (!m) return;
  const r = await post(db, {
    ledger: "loyalty_points", accountType: "user", accountId: b.customerId, scopeId: b.businessId, unit: "PTS", amount: program.pointsPerBooking,
    kind: "booking", referenceType: "booking", referenceId: b.id, memo: `Booking ${b.reference}`, idempotencyKey: `booking:${b.id}`,
  });
  if (!r.duplicate) {
    await db.update(loyaltyMembers).set({ lastActivityAt: new Date() }).where(eq(loyaltyMembers.id, m.id));
    await notify(db, [b.customerId], { type: "loyalty.earned", title: `+${program.pointsPerBooking} points`, body: `For your booking with ${program.name}.`, link: "/me/loyalty", dedupeKey: `loyalty:booking:${b.id}` });
  }
}

export const loyaltyRoutes: ModulePlugin = async (app, { db }) => {
  async function program(businessId: string) {
    const [p] = await db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.businessId, businessId));
    return p ?? null;
  }
  async function staff(req: AnyRequest, businessId: string) {
    const a = await requireBusinessAccess(db, req, businessId);
    if (!isCounterStaff(a.permissions as Set<string>)) throw forbidden("Your role can't manage loyalty.");
    await requireFlag(db, "loyalty", req.user ?? null);
    return a;
  }

  // ───────────── Business setup ─────────────

  app.get("/businesses/:id/loyalty", { schema: { tags: ["loyalty"], params: idParam } }, async (req) => {
    const a = await staff(req, req.params.id);
    const p = await program(a.businessId);
    const rewards = await db.select().from(loyaltyRewards).where(eq(loyaltyRewards.businessId, a.businessId)).orderBy(asc(loyaltyRewards.costPoints));
    const [stats] = await db.select({ members: sql<number>`count(*) filter (where ${loyaltyMembers.leftAt} is null)::int` }).from(loyaltyMembers).where(eq(loyaltyMembers.businessId, a.businessId));
    const [red] = await db.select({ open: sql<number>`count(*) filter (where ${loyaltyRedemptions.status} = 'issued')::int`, used: sql<number>`count(*) filter (where ${loyaltyRedemptions.status} = 'used')::int` })
      .from(loyaltyRedemptions).where(eq(loyaltyRedemptions.businessId, a.businessId));
    return { program: p, rewards, stats: { members: stats?.members ?? 0, openRedemptions: red?.open ?? 0, usedRedemptions: red?.used ?? 0 }, canEdit: a.permissions.has("campaigns.manage") };
  });

  app.put("/businesses/:id/loyalty", { schema: { tags: ["loyalty"], params: idParam, body: loyaltyProgramSchema } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await requireFlag(db, "loyalty", req.user);
    if (a.business.status !== "active") throw conflict("Restricted businesses can't run loyalty programs.");
    const v = req.body;
    const values = { ...v, tiers: [...v.tiers].sort((x, y) => x.minLifetimePoints - y.minLifetimePoints) };
    await db.insert(loyaltyPrograms).values({ businessId: a.businessId, ...values }).onConflictDoUpdate({ target: loyaltyPrograms.businessId, set: values });
    await audit(db, req, { action: "loyalty.program_updated", targetType: "business", targetId: a.businessId, businessId: a.businessId, metadata: { status: v.status, pointsPerVisit: v.pointsPerVisit } });
    return { program: await program(a.businessId) };
  });

  app.post("/businesses/:id/loyalty/rewards", { schema: { tags: ["loyalty"], params: idParam, body: loyaltyRewardSchema } }, async (req, reply) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    const p = await program(a.businessId);
    if (!p) throw conflict("Set up the program first.");
    if (req.body.minTier && !p.tiers.some((t) => t.name === req.body.minTier)) throw invalid("Choose one of your tiers.", [{ path: "minTier", message: "Unknown tier" }]);
    const [r] = await db.insert(loyaltyRewards).values({ businessId: a.businessId, ...req.body }).returning();
    await audit(db, req, { action: "loyalty.reward_created", targetType: "loyalty_reward", targetId: r!.id, businessId: a.businessId });
    return reply.status(201).send({ reward: r });
  });

  app.patch("/loyalty/rewards/:id", { schema: { tags: ["loyalty"], params: idParam, body: loyaltyRewardSchema.partial() } }, async (req) => {
    const [r] = await db.select().from(loyaltyRewards).where(eq(loyaltyRewards.id, req.params.id));
    if (!r) throw notFound("Reward");
    await requireBusinessAccess(db, req, r.businessId, "campaigns.manage");
    const [u] = await db.update(loyaltyRewards).set(req.body).where(eq(loyaltyRewards.id, r.id)).returning();
    return { reward: u };
  });

  app.get("/businesses/:id/loyalty/members", { schema: { tags: ["loyalty"], params: idParam, querystring: z.object({ q: z.string().trim().max(40).optional() }) } }, async (req) => {
    const a = await staff(req, req.params.id);
    const rows = await db.select({ m: loyaltyMembers, handle: userProfiles.handle, name: userProfiles.displayName }).from(loyaltyMembers)
      .innerJoin(userProfiles, eq(userProfiles.userId, loyaltyMembers.userId))
      .where(and(eq(loyaltyMembers.businessId, a.businessId), isNull(loyaltyMembers.leftAt),
        req.query.q ? sql`(${userProfiles.handle} ilike ${`%${req.query.q}%`} or ${userProfiles.displayName} ilike ${`%${req.query.q}%`} or ${loyaltyMembers.memberCode} = ${req.query.q.toUpperCase()})` : undefined))
      .orderBy(desc(loyaltyMembers.lastActivityAt)).limit(200);
    const p = await program(a.businessId);
    return {
      data: await Promise.all(rows.map(async ({ m, handle, name }) => ({
        id: m.id, memberCode: m.memberCode, handle, name, joinedAt: m.joinedAt, lastActivityAt: m.lastActivityAt,
        points: await pointsOf(db, m.userId, a.businessId), tier: tierFor(await lifetimePoints(db, m.userId, a.businessId), p?.tiers ?? []).current,
      }))),
    };
  });

  /** Counter staff give points (scan or type the member code). Limits stop mistakes and abuse; every issue is audited. */
  app.post("/businesses/:id/loyalty/issue", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["loyalty"], params: idParam, body: loyaltyIssueSchema } }, async (req) => {
    const a = await staff(req, req.params.id);
    const p = await program(a.businessId);
    if (!p || p.status !== "active") throw conflict("The loyalty program isn't active.");
    const { memberCode, reason, note, requestKey } = req.body;
    const points = req.body.points ?? p.pointsPerVisit;
    if (points > p.maxPointsPerIssue) throw invalid(`You can give at most ${p.maxPointsPerIssue} points at once.`, [{ path: "points", message: `Max ${p.maxPointsPerIssue}` }]);
    if (points <= 0) throw invalid("Enter how many points to give.", [{ path: "points", message: "Required" }]);
    const [m] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, a.businessId), eq(loyaltyMembers.memberCode, memberCode), isNull(loyaltyMembers.leftAt)));
    if (!m) throw notFound("Member");
    if (m.userId === req.user!.id) throw forbidden("You can't give points to yourself.");
    const dayStart = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`loyalty:${m.id}`}))`);
      const [prior] = await tx.select({ id: ledgerEntries.id }).from(ledgerEntries).where(and(eq(ledgerEntries.ledger, "loyalty_points"), eq(ledgerEntries.idempotencyKey, `issue:${a.businessId}:${requestKey}`)));
      if (!prior) {
        const [today] = await tx.select({ n: sql<number>`count(*)::int` }).from(ledgerEntries).where(and(
          eq(ledgerEntries.ledger, "loyalty_points"), eq(ledgerEntries.accountId, m.userId), eq(ledgerEntries.scopeId, a.businessId),
          eq(ledgerEntries.referenceType, "loyalty_issue"), gte(ledgerEntries.createdAt, dayStart)));
        if ((today?.n ?? 0) >= p.dailyLimitPerMember) throw conflict(`This member already received points ${p.dailyLimitPerMember} time${p.dailyLimitPerMember > 1 ? "s" : ""} today.`);
      }
      const r = await post(tx as unknown as Db, {
        ledger: "loyalty_points", accountType: "user", accountId: m.userId, scopeId: a.businessId, unit: "PTS", amount: points, kind: reason,
        referenceType: "loyalty_issue", referenceId: m.id, memo: note, idempotencyKey: `issue:${a.businessId}:${requestKey}`, createdBy: req.user!.id,
      });
      await tx.update(loyaltyMembers).set({ lastActivityAt: new Date() }).where(eq(loyaltyMembers.id, m.id));
      return r;
    });
    if (!result.duplicate) {
      await audit(db, req, { action: "loyalty.points_issued", targetType: "loyalty_member", targetId: m.id, businessId: a.businessId, metadata: { points, reason } });
      await notify(db, [m.userId], { type: "loyalty.earned", title: `+${points} points from ${p.name}`, link: "/me/loyalty", dedupeKey: `loyalty:issue:${result.entry.id}` });
    }
    return { issued: points, duplicate: result.duplicate, balance: await pointsOf(db, m.userId, a.businessId) };
  });

  /** Staff look up a reward code the customer shows, then mark it used. */
  app.post("/businesses/:id/loyalty/redemptions/lookup", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["loyalty"], params: idParam, body: z.object({ code: z.string().trim().toUpperCase().max(20) }) } }, async (req) => {
    const a = await staff(req, req.params.id);
    const [r] = await db.select({ r: loyaltyRedemptions, title: loyaltyRewards.title, name: userProfiles.displayName }).from(loyaltyRedemptions)
      .innerJoin(loyaltyRewards, eq(loyaltyRewards.id, loyaltyRedemptions.rewardId)).innerJoin(loyaltyMembers, eq(loyaltyMembers.id, loyaltyRedemptions.memberId))
      .innerJoin(userProfiles, eq(userProfiles.userId, loyaltyMembers.userId))
      .where(and(eq(loyaltyRedemptions.businessId, a.businessId), eq(loyaltyRedemptions.code, req.body.code)));
    if (!r) throw notFound("Reward code");
    const status = r.r.status === "issued" && r.r.expiresAt < new Date() ? "expired" : r.r.status;
    return { redemption: { id: r.r.id, code: r.r.code, reward: r.title, member: r.name, status, expiresAt: r.r.expiresAt, usedAt: r.r.usedAt } };
  });

  app.post("/loyalty/redemptions/:id/use", { schema: { tags: ["loyalty"], params: idParam } }, async (req) => {
    const [r] = await db.select().from(loyaltyRedemptions).where(eq(loyaltyRedemptions.id, req.params.id));
    if (!r) throw notFound("Reward code");
    await staff(req, r.businessId);
    const [u] = await db.update(loyaltyRedemptions).set({ status: "used", usedAt: new Date(), usedBy: req.user!.id })
      .where(and(eq(loyaltyRedemptions.id, r.id), eq(loyaltyRedemptions.status, "issued"), gt(loyaltyRedemptions.expiresAt, new Date()))).returning();
    if (!u) throw conflict(r.status === "used" ? "This code was already used." : "This code has expired or was cancelled.");
    await audit(db, req, { action: "loyalty.reward_used", targetType: "loyalty_redemption", targetId: r.id, businessId: r.businessId });
    return { redemption: { id: u.id, status: u.status, usedAt: u.usedAt } };
  });

  // ───────────── Customers ─────────────

  /** Public program page: what you earn, rewards, terms, and (signed in) your balance and tier. */
  app.get("/businesses/:id/loyalty/public", { schema: { tags: ["loyalty"], params: idParam } }, async (req) => {
    await requireFlag(db, "loyalty", req.user ?? null);
    const p = await program(req.params.id);
    if (!p || p.status !== "active") throw notFound("Loyalty program");
    const rewards = await db.select().from(loyaltyRewards).where(and(eq(loyaltyRewards.businessId, p.businessId), eq(loyaltyRewards.active, true))).orderBy(asc(loyaltyRewards.costPoints));
    let viewer = null;
    if (req.user) {
      const [m] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, p.businessId), eq(loyaltyMembers.userId, req.user.id), isNull(loyaltyMembers.leftAt)));
      if (m) viewer = { memberCode: m.memberCode, points: await pointsOf(db, req.user.id, p.businessId), tier: tierFor(await lifetimePoints(db, req.user.id, p.businessId), p.tiers), birthdayOptIn: m.birthdayOptIn };
    }
    return {
      program: { name: p.name, pointsPerVisit: p.pointsPerVisit, pointsPerBooking: p.pointsPerBooking, birthdayPoints: p.birthdayPoints, inactivityExpiryDays: p.inactivityExpiryDays, tiers: p.tiers, terms: p.terms },
      rewards: rewards.map((r) => ({ id: r.id, title: r.title, description: r.description, costPoints: r.costPoints, validDays: r.validDays, minTier: r.minTier })),
      viewer,
    };
  });

  app.post("/businesses/:id/loyalty/join", { schema: { tags: ["loyalty"], params: idParam, body: loyaltyJoinSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "loyalty", req.user);
    const p = await program(req.params.id);
    if (!p || p.status !== "active") throw notFound("Loyalty program");
    const [isMember] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, p.businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
    if (isMember) throw forbidden("Team members can't join their own business's program.");
    const [existing] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, p.businessId), eq(loyaltyMembers.userId, user.id)));
    if (existing && !existing.leftAt) throw conflict("You're already a member.");
    if (existing) await db.update(loyaltyMembers).set({ leftAt: null, birthdayOptIn: req.body.birthdayOptIn, joinedAt: new Date(), lastActivityAt: new Date() }).where(eq(loyaltyMembers.id, existing.id));
    else {
      for (let i = 0; i < 5; i++) {
        const [row] = await db.insert(loyaltyMembers).values({ businessId: p.businessId, userId: user.id, memberCode: code("M-"), birthdayOptIn: req.body.birthdayOptIn }).onConflictDoNothing().returning();
        if (row) break;
      }
    }
    await touchContact(db, p.businessId, user.id, "loyalty", "customer");
    return reply.status(201).send({ ok: true });
  });

  app.post("/businesses/:id/loyalty/leave", { schema: { tags: ["loyalty"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [m] = await db.update(loyaltyMembers).set({ leftAt: new Date() }).where(and(eq(loyaltyMembers.businessId, req.params.id), eq(loyaltyMembers.userId, user.id), isNull(loyaltyMembers.leftAt))).returning();
    if (!m) throw notFound("Membership");
    return { ok: true, note: "You left the program. Your points stay on your account under the program's terms if you rejoin." };
  });

  app.post("/businesses/:id/loyalty/redeem", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["loyalty"], params: idParam, body: loyaltyRedeemSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "loyalty", req.user);
    const p = await program(req.params.id);
    if (!p || p.status !== "active") throw notFound("Loyalty program");
    const [m] = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, p.businessId), eq(loyaltyMembers.userId, user.id), isNull(loyaltyMembers.leftAt)));
    if (!m) throw forbidden("Join the program first.");
    const [reward] = await db.select().from(loyaltyRewards).where(and(eq(loyaltyRewards.id, req.body.rewardId), eq(loyaltyRewards.businessId, p.businessId), eq(loyaltyRewards.active, true)));
    if (!reward) throw notFound("Reward");
    if (reward.minTier && tierRank(tierFor(await lifetimePoints(db, user.id, p.businessId), p.tiers).current, p.tiers) < tierRank(reward.minTier, p.tiers)) {
      throw forbidden(`This reward is for ${reward.minTier} members and above.`);
    }
    const key = `redeem:${m.id}:${req.body.requestKey}`;
    const out = await db.transaction(async (tx) => {
      const r = await debitIfCovered(tx as unknown as Db, {
        ledger: "loyalty_points", accountType: "user", accountId: user.id, scopeId: p.businessId, unit: "PTS", amount: -reward.costPoints, kind: "redeem",
        referenceType: "loyalty_reward", referenceId: reward.id, memo: reward.title, idempotencyKey: key, createdBy: user.id,
      });
      if (!r.ok) throw conflict(`You need ${reward.costPoints} points for this reward; you have ${r.balance}.`);
      if (r.duplicate) {
        const [existing] = await tx.select().from(loyaltyRedemptions).where(and(eq(loyaltyRedemptions.memberId, m.id), eq(loyaltyRedemptions.rewardId, reward.id))).orderBy(desc(loyaltyRedemptions.createdAt)).limit(1);
        return existing!;
      }
      const [red] = await tx.insert(loyaltyRedemptions).values({
        businessId: p.businessId, memberId: m.id, rewardId: reward.id, points: reward.costPoints, code: code("RW-"), expiresAt: new Date(Date.now() + reward.validDays * 86_400_000),
      }).returning();
      await tx.update(loyaltyMembers).set({ lastActivityAt: new Date() }).where(eq(loyaltyMembers.id, m.id));
      return red!;
    });
    return reply.status(201).send({ redemption: { id: out.id, code: out.code, reward: reward.title, expiresAt: out.expiresAt, status: out.status } });
  });

  app.get("/me/loyalty", { schema: { tags: ["loyalty"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ m: loyaltyMembers, p: loyaltyPrograms, b: businesses }).from(loyaltyMembers)
      .innerJoin(loyaltyPrograms, eq(loyaltyPrograms.businessId, loyaltyMembers.businessId)).innerJoin(businesses, eq(businesses.id, loyaltyMembers.businessId))
      .where(and(eq(loyaltyMembers.userId, user.id), isNull(loyaltyMembers.leftAt))).orderBy(desc(loyaltyMembers.lastActivityAt));
    return {
      data: await Promise.all(rows.map(async ({ m, p, b }) => {
        const history = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.ledger, "loyalty_points"), eq(ledgerEntries.accountId, user.id), eq(ledgerEntries.scopeId, b.id)))
          .orderBy(desc(ledgerEntries.createdAt)).limit(20);
        const redemptions = await db.select({ r: loyaltyRedemptions, title: loyaltyRewards.title }).from(loyaltyRedemptions).innerJoin(loyaltyRewards, eq(loyaltyRewards.id, loyaltyRedemptions.rewardId))
          .where(eq(loyaltyRedemptions.memberId, m.id)).orderBy(desc(loyaltyRedemptions.createdAt)).limit(20);
        return {
          business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl }, program: { name: p.name, status: p.status, inactivityExpiryDays: p.inactivityExpiryDays },
          memberCode: m.memberCode, points: await pointsOf(db, user.id, b.id), tier: tierFor(await lifetimePoints(db, user.id, b.id), p.tiers),
          history: history.map((h) => ({ id: h.id, amount: h.amount, kind: h.kind, memo: h.memo, at: h.createdAt })),
          redemptions: redemptions.map(({ r, title }) => ({ id: r.id, reward: title, code: r.code, status: r.status === "issued" && r.expiresAt < new Date() ? "expired" : r.status, expiresAt: r.expiresAt, usedAt: r.usedAt })),
        };
      })),
    };
  });
};

/** Birthday points (opted-in members) and inactivity expiry. Runs on the API's minute tick; every posting is idempotent. */
export async function tickLoyalty(db: Db, now = new Date()) {
  const md = now.toISOString().slice(5, 10);
  const year = now.getUTCFullYear();
  const birthdays = await db.select({ m: loyaltyMembers, p: loyaltyPrograms }).from(loyaltyMembers)
    .innerJoin(loyaltyPrograms, eq(loyaltyPrograms.businessId, loyaltyMembers.businessId)).innerJoin(users, eq(users.id, loyaltyMembers.userId))
    .where(and(eq(loyaltyMembers.birthdayOptIn, true), isNull(loyaltyMembers.leftAt), eq(loyaltyPrograms.status, "active"), gt(loyaltyPrograms.birthdayPoints, 0),
      sql`to_char(${users.birthDate}, 'MM-DD') = ${md}`, sql`coalesce(${loyaltyMembers.lastBirthdayYear}, 0) < ${year}`));
  for (const { m, p } of birthdays) {
    const r = await post(db, { ledger: "loyalty_points", accountType: "user", accountId: m.userId, scopeId: m.businessId, unit: "PTS", amount: p.birthdayPoints, kind: "birthday", memo: "Happy birthday", idempotencyKey: `birthday:${m.id}:${year}` });
    await db.update(loyaltyMembers).set({ lastBirthdayYear: year }).where(eq(loyaltyMembers.id, m.id));
    if (!r.duplicate) await notify(db, [m.userId], { type: "loyalty.birthday", title: `Happy birthday from ${p.name}!`, body: `+${p.birthdayPoints} points.`, link: "/me/loyalty", dedupeKey: `loyalty:birthday:${m.id}:${year}` });
  }
  const programs = await db.select().from(loyaltyPrograms).where(sql`${loyaltyPrograms.inactivityExpiryDays} is not null`);
  let expired = 0;
  for (const p of programs) {
    const cutoff = new Date(now.getTime() - p.inactivityExpiryDays! * 86_400_000);
    const idle = await db.select().from(loyaltyMembers).where(and(eq(loyaltyMembers.businessId, p.businessId), lt(loyaltyMembers.lastActivityAt, cutoff)));
    for (const m of idle) {
      const bal = await pointsOf(db, m.userId, p.businessId);
      if (bal <= 0) continue;
      const r = await post(db, { ledger: "loyalty_points", accountType: "user", accountId: m.userId, scopeId: p.businessId, unit: "PTS", amount: -bal, kind: "expire", memo: `No activity for ${p.inactivityExpiryDays} days`, idempotencyKey: `expire:${m.id}:${m.lastActivityAt.toISOString()}` });
      if (!r.duplicate) expired++;
    }
  }
  return { birthdays: birthdays.length, expired };
}
