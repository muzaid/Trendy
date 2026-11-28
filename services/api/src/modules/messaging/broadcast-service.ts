import {
  auditLogs, broadcasts, businessBlocks, businessFollows, businessMembers, businessSubscriptions, businesses, competitionEntries, competitions,
  countryPolicies, notificationDeliveries, notifications, users, type Broadcast, type Db,
} from "@vybe/db";
import {
  BROADCAST_LIMITS, broadcastEligibility, type BroadcastData, type BroadcastType, type SuppressionReason,
} from "@vybe/domain";
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { loadPreferences, notify } from "../../lib/notify";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;
const DAY = 86_400_000;
type Audience = BroadcastData["audience"];

export interface AudienceResult {
  /** People in the chosen segment (before consent and safeguards). */
  segment: number;
  eligible: string[];
  suppressed: Partial<Record<SuppressionReason, number>>;
}

export const basisFor = (a: Audience) => (a.kind === "competition_participants" ? "service_relationship" : "marketing_opt_in") as "marketing_opt_in" | "service_relationship";

/**
 * Who would receive a broadcast right now, and why everyone else is excluded. Used for the pre-send estimate
 * and again at send time (so consent changes made after scheduling are honoured). Only counts leave the API —
 * never individual follower data.
 */
export async function computeAudience(db: Tx, businessId: string, audience: Audience, now: Date, opts: { excludeBroadcastId?: string } = {}): Promise<AudienceResult> {
  const basis = basisFor(audience);
  let candidates: string[];
  if (audience.kind === "competition_participants") {
    const rows = await db.selectDistinct({ userId: competitionEntries.userId }).from(competitionEntries)
      .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
      .where(and(eq(competitionEntries.competitionId, audience.competitionId), eq(competitions.businessId, businessId), ne(competitionEntries.status, "withdrawn")));
    candidates = rows.map((r) => r.userId);
  } else {
    const [f, s] = await Promise.all([
      db.select({ userId: businessFollows.userId }).from(businessFollows).where(eq(businessFollows.businessId, businessId)),
      db.select({ userId: businessSubscriptions.userId }).from(businessSubscriptions).where(eq(businessSubscriptions.businessId, businessId)),
    ]);
    candidates = [...new Set([...f, ...s].map((r) => r.userId))];
  }
  if (!candidates.length) return { segment: 0, eligible: [], suppressed: {} };

  let people = await db.select({ id: users.id, country: users.country, locale: users.locale, birthDate: users.birthDate, status: users.status })
    .from(users).where(inArray(users.id, candidates)).orderBy(asc(users.createdAt));
  if (audience.kind === "subscribers") {
    if (audience.countries.length) people = people.filter((p) => audience.countries.includes(p.country));
    if (audience.languages.length) people = people.filter((p) => audience.languages.some((l) => p.locale.toLowerCase().startsWith(l.toLowerCase())));
  }
  const ids = people.map((p) => p.id);
  if (!ids.length) return { segment: 0, eligible: [], suppressed: {} };

  const since = new Date(now.getTime() - 7 * DAY);
  const [subs, blocks, team, policies, perBiz, perUser, prefs] = await Promise.all([
    db.select().from(businessSubscriptions).where(and(eq(businessSubscriptions.businessId, businessId), inArray(businessSubscriptions.userId, ids))),
    db.select().from(businessBlocks).where(and(eq(businessBlocks.businessId, businessId), inArray(businessBlocks.userId, ids))),
    db.select({ userId: businessMembers.userId }).from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.status, "active"))),
    db.select().from(countryPolicies).where(eq(countryPolicies.featureKey, "broadcasts")).orderBy(asc(countryPolicies.policyVersion)),
    db.select({ userId: notifications.userId, n: sql<number>`count(*)::int` }).from(notifications)
      .innerJoin(broadcasts, eq(broadcasts.id, notifications.broadcastId))
      .where(and(eq(broadcasts.businessId, businessId), inArray(notifications.userId, ids), gt(notifications.createdAt, since), opts.excludeBroadcastId ? ne(broadcasts.id, opts.excludeBroadcastId) : undefined))
      .groupBy(notifications.userId),
    db.select({ userId: notifications.userId, n: sql<number>`count(*)::int` }).from(notifications)
      .where(and(eq(notifications.category, "announcements"), inArray(notifications.userId, ids), gt(notifications.createdAt, since),
        opts.excludeBroadcastId ? sql`${notifications.broadcastId} is distinct from ${opts.excludeBroadcastId}` : undefined))
      .groupBy(notifications.userId),
    loadPreferences(db, ids),
  ]);
  const countryOn = (code: string) => policies.filter((p) => p.countryCode === code && p.effectiveAt <= now).at(-1)?.enabled ?? false;
  const teamSet = new Set(team.map((t) => t.userId));

  const eligible: string[] = [];
  const suppressed: Partial<Record<SuppressionReason, number>> = {};
  for (const p of people) {
    const sub = subs.find((s) => s.userId === p.id);
    const reason = broadcastEligibility(basis, {
      subscription: (sub?.status as "subscribed" | "unsubscribed" | undefined) ?? null,
      blockedBusiness: blocks.some((b) => b.userId === p.id),
      birthDate: new Date(p.birthDate),
      countryBroadcastsEnabled: countryOn(p.country),
      active: p.status === "active",
      isParticipant: basis === "service_relationship",
      isTeamMember: teamSet.has(p.id),
      fromThisBusinessLast7d: perBiz.find((r) => r.userId === p.id)?.n ?? 0,
      // Service notices to participants don't count against the person's marketing allowance.
      announcementsLast7d: basis === "marketing_opt_in" ? perUser.find((r) => r.userId === p.id)?.n ?? 0 : 0,
      userWeeklyMax: basis === "marketing_opt_in" ? prefs.get(p.id)!.maxAnnouncementsPerWeek : Number.MAX_SAFE_INTEGER,
    }, now);
    if (reason) suppressed[reason] = (suppressed[reason] ?? 0) + 1;
    else eligible.push(p.id);
  }
  const [biz] = await db.select({ v: businesses.verificationStatus }).from(businesses).where(eq(businesses.id, businessId));
  if (biz?.v !== "verified" && eligible.length > BROADCAST_LIMITS.unverifiedRecipientCap) {
    suppressed.recipient_cap = eligible.length - BROADCAST_LIMITS.unverifiedRecipientCap;
    eligible.length = BROADCAST_LIMITS.unverifiedRecipientCap;
  }
  return { segment: people.length, eligible, suppressed };
}

/** Business-level sends counted around a send time (non-cancelled broadcasts). */
export async function businessSendCounts(db: Tx, businessId: string, at: Date, excludeId?: string) {
  const within = async (ms: number) => {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(broadcasts).where(and(
      eq(broadcasts.businessId, businessId), ne(broadcasts.status, "cancelled"),
      sql`${broadcasts.scheduledAt} > ${new Date(at.getTime() - ms)} and ${broadcasts.scheduledAt} < ${new Date(at.getTime() + ms)}`,
      excludeId ? ne(broadcasts.id, excludeId) : undefined,
    ));
    return r?.n ?? 0;
  };
  return { day: await within(DAY), week: await within(7 * DAY) };
}

const BATCH = 200;

/** Fan out a due broadcast. Resumable and idempotent: per-user dedupe keys mean a retry never double-sends. */
export async function sendBroadcast(db: Db, broadcastId: string, now = new Date()) {
  const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, broadcastId));
  if (!b || (b.status !== "scheduled" && b.status !== "sending")) return { skipped: true };
  const [biz] = await db.select().from(businesses).where(eq(businesses.id, b.businessId));
  if (!biz || biz.status !== "active") {
    await db.update(broadcasts).set({ status: "cancelled" }).where(eq(broadcasts.id, b.id));
    return { skipped: true };
  }
  await db.update(broadcasts).set({ status: "sending", startedAt: b.startedAt ?? now }).where(eq(broadcasts.id, b.id));
  const audience = b.audience as Audience;
  const { eligible, suppressed } = await computeAudience(db, b.businessId, audience, now, { excludeBroadcastId: b.id });
  const service = b.consentBasis === "service_relationship";
  for (let i = 0; i < eligible.length; i += BATCH) {
    await notify(db, eligible.slice(i, i + BATCH), {
      type: service ? "competition.update" : `broadcast.${b.type as BroadcastType}`,
      title: `${biz.name}: ${b.title}`, body: b.body, link: b.link ?? undefined, dedupeKey: `broadcast:${b.id}`, broadcastId: b.id, now,
    });
  }
  await refreshBroadcastStats(db, b, { eligible: eligible.length, suppressed });
  await db.update(broadcasts).set({ status: "sent", sentAt: now }).where(eq(broadcasts.id, b.id));
  await db.insert(auditLogs).values({ actorId: null, businessId: b.businessId, action: "broadcast.sent", targetType: "broadcast", targetId: b.id, metadata: { eligible: eligible.length } });
  return { sent: eligible.length };
}

export async function refreshBroadcastStats(db: Tx, b: Broadcast, extra?: { eligible: number; suppressed: Partial<Record<SuppressionReason, number>> }) {
  const [counts] = await db.select({
    delivered: sql<number>`count(*) filter (where ${notifications.inAppVisible})::int`,
  }).from(notifications).where(eq(notifications.broadcastId, b.id));
  const [email] = await db.select({ n: sql<number>`count(*)::int` }).from(notificationDeliveries)
    .innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
    .where(and(eq(notifications.broadcastId, b.id), eq(notificationDeliveries.channel, "email"), inArray(notificationDeliveries.status, ["queued", "sent"])));
  await db.update(broadcasts).set({
    deliveredCount: counts?.delivered ?? 0, emailCount: email?.n ?? 0,
    ...(extra ? { eligibleCount: extra.eligible, suppressed: extra.suppressed as Record<string, number> } : {}),
  }).where(eq(broadcasts.id, b.id));
}
