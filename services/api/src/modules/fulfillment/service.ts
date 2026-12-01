import {
  businessFulfillmentMetrics, businessMembers, businesses, competitionAwards, competitionEntries, competitionResults,
  competitions, fulfillmentCases, fulfillmentEvents, fulfillmentPrivate, ledgerEntries, notifications, prizeReservations,
  rewardLiabilityLedger, userProfiles, users, winnerPublications, type Db, type FulfillmentCase,
} from "@vybe/db";
import { decryptJson, encryptJson } from "@vybe/db/crypto";
import {
  AUTO_CLOSE_DAYS, CLAIM_DATA_RETENTION_DAYS, CLAIM_REMINDER_HOURS, canAct, claimDeadline, evaluateEligibility, isOverdue, nextAlternate,
  ordinal, shouldFreeze, type Actor, type FulfillmentAction, type FulfillmentStatus, type ShippingAddress,
} from "@vybe/domain";
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { conflict, forbidden } from "../../lib/errors";
import { post } from "../../lib/ledger";
import { entrantFor, loadFull, rulesOf, type FullCompetition } from "../competitions/service";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;
const DAY = 86_400_000;
/** Participant rewards get a fixed claim window (they need no address for most methods). */
export const REWARD_CLAIM_DAYS = 30;

export interface PrivateData { shipping?: ShippingAddress; deliveryEmail?: string; note?: string; code?: string; codeInstructions?: string }

// ── Notifications: preference-aware pipeline (in-app + queued email), idempotent by dedupe key ──
export { notify } from "../../lib/notify";
import { notify } from "../../lib/notify";

export async function fulfillmentTeam(db: Tx, businessId: string) {
  const rows = await db.select({ userId: businessMembers.userId, role: businessMembers.role }).from(businessMembers)
    .where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.status, "active"), inArray(businessMembers.role, ["owner", "admin", "manager", "support_agent"])));
  return rows.map((r) => r.userId);
}

export async function staffUsers(db: Tx) {
  return (await db.select({ id: users.id }).from(users).where(inArray(users.platformRole, ["moderator", "admin"]))).map((u) => u.id);
}

// ── Reservations & ledger (at publication) ──

/** Lock each prize's quantity and the reward cap for a published competition. Idempotent. */
export async function createReservations(tx: Tx, f: FullCompetition, verifiedBy: string | null) {
  const now = new Date();
  for (const p of f.prizes) {
    const verified = p.assuranceStatus === "verified";
    await tx.insert(prizeReservations).values({
      competitionId: f.c.id, prizeId: p.id, quantityReserved: p.quantity,
      assuranceType: p.riskTier === "low" ? "declaration" : "evidence_and_review", assuranceStatus: verified ? "verified" : "declared",
      verifiedBy: verified ? verifiedBy : null, verifiedAt: verified ? now : null,
    }).onConflictDoNothing();
    await tx.insert(rewardLiabilityLedger).values({
      competitionId: f.c.id, businessId: f.c.businessId, prizeId: p.id, rewardKind: "prize",
      label: p.rank ? `${ordinal(p.rank)} place — ${p.title}` : `${p.awardName} — ${p.title}`,
      expectedQuantity: p.quantity, reservedQuantity: p.quantity, unitValueMinor: p.valueMinor, currency: f.c.currency,
    }).onConflictDoNothing();
  }
  if (f.reward) {
    const r = f.reward;
    const verified = r.assuranceStatus === "verified";
    await tx.insert(prizeReservations).values({
      competitionId: f.c.id, rewardId: r.id, quantityReserved: r.cap,
      assuranceType: r.riskTier === "low" ? "declaration" : "evidence_and_review", assuranceStatus: verified ? "verified" : "declared",
      verifiedBy: verified ? verifiedBy : null, verifiedAt: verified ? now : null,
    }).onConflictDoNothing();
    await tx.insert(rewardLiabilityLedger).values({
      competitionId: f.c.id, businessId: f.c.businessId, rewardId: r.id, rewardKind: "participant_reward", label: `Every eligible finisher — ${r.title}`,
      expectedQuantity: r.cap, reservedQuantity: r.cap, unitValueMinor: r.unitValueMinor, currency: f.c.currency,
    }).onConflictDoNothing();
  }
}

// ── Issuing cases (at finalisation) ──

/**
 * Create the fulfilment case for an award. Idempotent (unique award id). Increments the ledger's issued
 * quantity, which a DB check constraint keeps ≤ the reserved quantity — so a prize can never be issued
 * to more winners than it was reserved for.
 */
export async function issueCase(tx: Tx, f: FullCompetition, award: typeof competitionAwards.$inferSelect, now: Date, replacesCaseId: string | null = null) {
  const [existing] = await tx.select().from(fulfillmentCases).where(eq(fulfillmentCases.awardId, award.id)).limit(1);
  if (existing) return existing;
  const prize = award.prizeId ? f.prizes.find((p) => p.id === award.prizeId) : null;
  const reward = award.rewardId ? f.reward : null;
  if (!prize && !reward) throw conflict("Award has no prize or reward.");
  const ledgerWhere = prize ? eq(rewardLiabilityLedger.prizeId, prize.id) : eq(rewardLiabilityLedger.rewardId, reward!.id);
  const bumped = await tx.update(rewardLiabilityLedger).set({ issuedQuantity: sql`${rewardLiabilityLedger.issuedQuantity} + 1` })
    .where(and(ledgerWhere, sql`${rewardLiabilityLedger.issuedQuantity} < ${rewardLiabilityLedger.reservedQuantity}`)).returning({ id: rewardLiabilityLedger.id });
  if (!bumped.length) throw conflict("This prize has no reserved quantity left to issue.");

  const [c] = await tx.insert(fulfillmentCases).values({
    awardId: award.id, competitionId: f.c.id, businessId: f.c.businessId, prizeId: prize?.id ?? null, rewardId: reward?.id ?? null,
    winnerUserId: award.userId, kind: award.kind, method: prize?.fulfillmentMethod ?? reward!.fulfillmentMethod,
    deliveryDays: prize?.deliveryDays ?? reward!.deliveryDays,
    claimDeadline: claimDeadline(now, prize?.claimWindowDays ?? REWARD_CLAIM_DAYS), replacesCaseId, createdAt: now,
  }).returning();
  await tx.insert(fulfillmentEvents).values({ caseId: c!.id, type: replacesCaseId ? "alternate_awarded" : "awarded", actorType: "system", toStatus: "claim_pending", safeMetadata: { kind: award.kind }, createdAt: now });
  // Prize Vault: a cash prize is recorded in the winner's Earnings as pending (owed by the sponsor, not paid by VYBE).
  if (prize?.prizeType === "cash" && prize.valueMinor > 0) {
    await post(tx, {
      ledger: "creator_earnings", accountType: "user", accountId: award.userId, scopeId: f.c.businessId, unit: f.c.currency, amount: prize.valueMinor, bucket: "pending",
      kind: "competition_prize", referenceType: "fulfillment_case", referenceId: c!.id, memo: `Cash prize: ${f.c.title}`, idempotencyKey: `prize:${c!.id}:awarded`,
    });
  }

  if (award.kind === "prize") {
    const [entry] = await tx.select().from(competitionEntries).where(eq(competitionEntries.id, award.entryId));
    const [profile] = await tx.select().from(userProfiles).where(eq(userProfiles.userId, award.userId));
    const [u] = await tx.select({ country: users.country }).from(users).where(eq(users.id, award.userId));
    const [result] = await tx.select({ rank: competitionResults.rank }).from(competitionResults).where(eq(competitionResults.entryId, award.entryId));
    await tx.insert(winnerPublications).values({
      awardId: award.id, caseId: c!.id, competitionId: f.c.id, userId: award.userId, consent: !!entry?.publicConsent,
      displayNameSnapshot: profile?.displayName ?? "Winner", countryCode: u!.country, mediaPermission: !!entry?.publicConsent,
      rank: prize?.kind === "rank" ? prize.rank : result?.rank ?? null, publicationStart: now,
    }).onConflictDoNothing();
  }
  const title = prize ? `You won ${prize.kind === "rank" ? `${ordinal(prize.rank ?? 0)} place` : prize.awardName} in ${f.c.title}!` : `You earned ${reward!.title} in ${f.c.title}`;
  await notify(tx, [award.userId], { type: "prize.awarded", title, body: `Claim it by ${c!.claimDeadline.toUTCString()}.`, link: "/me/rewards", dedupeKey: `awarded:${c!.id}` });
  return c!;
}

/** Issue cases for every award of a finalised competition (safe to call repeatedly). */
export async function issueAllCases(tx: Tx, competitionId: string, now: Date) {
  const f = (await loadFull(tx, competitionId))!;
  const awards = await tx.select().from(competitionAwards).where(eq(competitionAwards.competitionId, competitionId)).orderBy(asc(competitionAwards.createdAt));
  for (const a of awards) if (a.status === "awarded") await issueCase(tx, f, a, now);
}

// ── Transitions ──

/**
 * The only way a case changes status. Checks the actor against the state machine and uses an
 * optimistic status guard, so concurrent or replayed requests can't double-apply a step.
 */
export async function transition(
  tx: Tx, c: FulfillmentCase, action: FulfillmentAction, actor: Actor, actorId: string | null,
  opts: { to?: FulfillmentStatus; patch?: Partial<typeof fulfillmentCases.$inferInsert>; metadata?: Record<string, unknown>; evidenceAssetId?: string | null; now?: Date } = {},
) {
  const check = canAct(action, c.status as FulfillmentStatus, actor);
  if (!check.ok) throw actor === "winner" || actor === "business" ? conflict(check.reason) : forbidden(check.reason);
  const to = opts.to ?? check.to ?? (c.status as FulfillmentStatus);
  const now = opts.now ?? new Date();
  const [updated] = await tx.update(fulfillmentCases).set({ ...opts.patch, status: to, updatedAt: now })
    .where(and(eq(fulfillmentCases.id, c.id), eq(fulfillmentCases.status, c.status))).returning();
  if (!updated) throw conflict("This prize was updated by someone else. Refresh and try again.");
  await tx.insert(fulfillmentEvents).values({
    caseId: c.id, type: action, actorType: actor, actorId, fromStatus: c.status, toStatus: to, safeMetadata: opts.metadata ?? {}, evidenceAssetId: opts.evidenceAssetId ?? null, createdAt: now,
  });
  await syncPrizeEarnings(tx, c, to);
  // Ledger: count fulfilment when a case first reaches delivered/closed.
  if ((to === "delivered" || to === "closed") && !c.deliveredAt && !["delivered", "closed"].includes(c.status)) {
    await tx.update(rewardLiabilityLedger).set({ fulfilledQuantity: sql`${rewardLiabilityLedger.fulfilledQuantity} + 1` })
      .where(c.prizeId ? eq(rewardLiabilityLedger.prizeId, c.prizeId) : eq(rewardLiabilityLedger.rewardId, c.rewardId!));
  }
  return updated;
}

/**
 * Keep the Earnings record of a cash prize in step with its case: confirmed by the winner (closed) → available;
 * expired or cancelled → reversed. Idempotent per case and step, and a no-op for non-cash prizes.
 */
export async function syncPrizeEarnings(tx: Tx, c: FulfillmentCase, to: FulfillmentStatus) {
  if (!["closed", "expired", "cancelled"].includes(to)) return;
  const [awarded] = await tx.select().from(ledgerEntries).where(and(eq(ledgerEntries.ledger, "creator_earnings"), eq(ledgerEntries.idempotencyKey, `prize:${c.id}:awarded`)));
  if (!awarded) return;
  const base = { ledger: "creator_earnings" as const, accountType: "user" as const, accountId: awarded.accountId, scopeId: awarded.scopeId, unit: awarded.unit, kind: "competition_prize", referenceType: "fulfillment_case", referenceId: c.id };
  if (to === "closed") {
    await post(tx, { ...base, amount: -awarded.amount, bucket: "pending", memo: "Cash prize confirmed received", idempotencyKey: `prize:${c.id}:release-out` });
    await post(tx, { ...base, amount: awarded.amount, bucket: "available", memo: awarded.memo ?? "Cash prize", idempotencyKey: `prize:${c.id}:release-in` });
  } else {
    await post(tx, { ...base, amount: -awarded.amount, bucket: "pending", memo: to === "expired" ? "Prize not claimed in time" : "Prize cancelled", idempotencyKey: `prize:${c.id}:reversed` });
  }
}

export async function readPrivate(db: Tx, caseId: string): Promise<PrivateData | null> {
  const [row] = await db.select().from(fulfillmentPrivate).where(eq(fulfillmentPrivate.caseId, caseId)).limit(1);
  if (!row?.ciphertext) return null;
  return decryptJson<PrivateData>(row.ciphertext);
}

export async function writePrivate(db: Tx, caseId: string, patch: PrivateData) {
  const current = (await readPrivate(db, caseId)) ?? {};
  const ciphertext = encryptJson({ ...current, ...patch });
  await db.insert(fulfillmentPrivate).values({ caseId, ciphertext }).onConflictDoUpdate({ target: fulfillmentPrivate.caseId, set: { ciphertext, purgedAt: null } });
}

// ── Expiry & alternates ──

/** Expire an unclaimed case and pass the prize/reward to the next eligible entrant under the published rules. */
export async function expireAndReassign(db: Db, c: FulfillmentCase, now: Date) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${competitions} where id = ${c.competitionId} for update`);
    const [fresh] = await tx.select().from(fulfillmentCases).where(eq(fulfillmentCases.id, c.id));
    if (!fresh || fresh.status !== "claim_pending") return null;
    await transition(tx, fresh, "expire", "system", null, { patch: { expiredAt: now }, now });
    await tx.update(competitionAwards).set({ status: "expired" }).where(eq(competitionAwards.id, fresh.awardId));
    await tx.update(rewardLiabilityLedger).set({ issuedQuantity: sql`${rewardLiabilityLedger.issuedQuantity} - 1`, expiredQuantity: sql`${rewardLiabilityLedger.expiredQuantity} + 1` })
      .where(fresh.prizeId ? eq(rewardLiabilityLedger.prizeId, fresh.prizeId) : eq(rewardLiabilityLedger.rewardId, fresh.rewardId!));
    await notify(tx, [fresh.winnerUserId], { type: "prize.expired", title: "Your prize claim window has closed", body: "Under the competition rules it passes to the next eligible entrant.", link: "/me/rewards", dedupeKey: `expired:${fresh.id}` });

    const f = (await loadFull(tx, fresh.competitionId))!;
    const rules = rulesOf(f);
    const kind = fresh.kind as "prize" | "participant_reward";
    const priorAwards = await tx.select().from(competitionAwards).where(and(eq(competitionAwards.competitionId, f.c.id), eq(competitionAwards.kind, kind)));
    const blocked = new Set(priorAwards.map((a) => a.userId));
    let candidates: { entryId: string; userId: string; rank: number }[];
    if (kind === "prize") {
      const ranked = await tx.select({ entryId: competitionResults.entryId, rank: competitionResults.rank, userId: competitionEntries.userId })
        .from(competitionResults).innerJoin(competitionEntries, eq(competitionEntries.id, competitionResults.entryId))
        .where(eq(competitionResults.competitionId, f.c.id)).orderBy(asc(competitionResults.rank));
      candidates = ranked;
    } else {
      const accepted = await tx.select().from(competitionEntries).where(and(eq(competitionEntries.competitionId, f.c.id), eq(competitionEntries.status, "accepted"))).orderBy(asc(competitionEntries.submittedAt));
      candidates = accepted.map((e, i) => ({ entryId: e.id, userId: e.userId, rank: i + 1 }));
    }
    // Walk the published order, skipping anyone no longer eligible.
    while (true) {
      const next = nextAlternate(candidates, blocked);
      if (!next) break;
      blocked.add(next.userId);
      const who = await entrantFor(tx, next.userId, f);
      if (!evaluateEligibility({ eligibility: rules.eligibility, entryRules: { maxEntriesPerPerson: Number.MAX_SAFE_INTEGER } }, who, now).eligible) continue;
      const [award] = await tx.insert(competitionAwards).values({
        competitionId: f.c.id, kind, prizeId: fresh.prizeId, rewardId: fresh.rewardId, entryId: next.entryId, userId: next.userId, createdAt: now,
      }).onConflictDoNothing().returning();
      if (!award) continue;
      const created = await issueCase(tx, f, award, now, fresh.id);
      await tx.insert(fulfillmentEvents).values({ caseId: fresh.id, type: "passed_to_alternate", actorType: "system", safeMetadata: { newCaseId: created.id }, createdAt: now });
      return created;
    }
    await tx.insert(fulfillmentEvents).values({ caseId: fresh.id, type: "no_alternate", actorType: "system", safeMetadata: {}, createdAt: now });
    return null;
  });
}

// ── Metrics & escalation ──

export async function computeMetrics(db: Tx, businessId: string, now = new Date()) {
  const since = new Date(now.getTime() - 180 * DAY);
  const cases = await db.select().from(fulfillmentCases).where(and(eq(fulfillmentCases.businessId, businessId), sql`${fulfillmentCases.createdAt} >= ${since}`));
  const due = cases.filter((c) => c.dueAt && c.dueAt <= now);
  const onTime = due.filter((c) => c.deliveredAt && c.deliveredAt <= new Date(c.dueAt!.getTime() + (c.method === "shipping" ? 14 * DAY : 0))).length;
  const verified = cases.filter((c) => ["delivered", "closed"].includes(c.status) && c.evidenceLevel && c.evidenceLevel !== "sponsor_reported").length;
  const unresolvedOverdue = cases.filter((c) => isOverdue({ status: c.status as FulfillmentStatus, dueAt: c.dueAt }, now)).length;
  const openDisputes = cases.filter((c) => c.status === "disputed").length;
  const upheld = cases.filter((c) => c.resolvedAt && c.resolvedAt.getTime() > now.getTime() - 90 * DAY && ["redeliver", "sponsor_at_fault_closed"].includes(c.disputeResolution ?? "")).length;
  const m = { dueCases: due.length, onTime, verifiedCompletions: verified, unresolvedOverdue, openDisputes, disputesUpheld90d: upheld };
  await db.insert(businessFulfillmentMetrics).values({ businessId, ...m, computedAt: now })
    .onConflictDoUpdate({ target: businessFulfillmentMetrics.businessId, set: { ...m, computedAt: now } });
  return m;
}

/** Apply the escalation policy: freeze new competitions when obligations are being missed. */
export async function applyEscalation(db: Tx, businessId: string, now = new Date()) {
  const m = await computeMetrics(db, businessId, now);
  const decision = shouldFreeze(m);
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (decision.freeze && !b!.competitionsFrozenAt) {
    await db.update(businesses).set({ competitionsFrozenAt: now, competitionsFrozenReason: decision.reason }).where(eq(businesses.id, businessId));
    await notify(db, await fulfillmentTeam(db, businessId), {
      type: "business.frozen", title: "New competitions are paused for your business",
      body: `${decision.reason} Deliver outstanding prizes or contact support to appeal.`, link: `/studio/${businessId}/fulfillment`, dedupeKey: `frozen:${businessId}:${now.toISOString().slice(0, 10)}`,
    });
    await notify(db, await staffUsers(db), { type: "ops.frozen", title: `${b!.name}: competitions frozen`, body: decision.reason ?? "", link: "/admin/fulfillment?view=frozen", dedupeKey: `ops-frozen:${businessId}:${now.toISOString().slice(0, 10)}` });
  }
  return { metrics: m, frozen: decision.freeze || !!b!.competitionsFrozenAt };
}

// ── Background job ──

export async function tickFulfillment(db: Db, now = new Date()) {
  const touched = new Set<string>();
  // 1. Expire unclaimed prizes → alternates
  const expiring = await db.select().from(fulfillmentCases).where(and(eq(fulfillmentCases.status, "claim_pending"), lte(fulfillmentCases.claimDeadline, now)));
  for (const c of expiring) { await expireAndReassign(db, c, now); touched.add(c.businessId); }

  // 2. Claim reminders
  const soon = new Date(now.getTime() + CLAIM_REMINDER_HOURS * 3_600_000);
  const remind = await db.select().from(fulfillmentCases).where(and(eq(fulfillmentCases.status, "claim_pending"), lte(fulfillmentCases.claimDeadline, soon), isNull(fulfillmentCases.reminderSentAt)));
  for (const c of remind) {
    await notify(db, [c.winnerUserId], { type: "prize.claim_reminder", title: "Reminder: claim your prize", body: `Your claim window closes ${c.claimDeadline.toUTCString()}.`, link: "/me/rewards", dedupeKey: `reminder:${c.id}` });
    await db.update(fulfillmentCases).set({ reminderSentAt: now }).where(eq(fulfillmentCases.id, c.id));
  }

  // 3. Overdue detection → notify sponsor team + VYBE operations
  const open = await db.select().from(fulfillmentCases).where(and(inArray(fulfillmentCases.status, ["claimed", "preparing", "shipped"]), isNull(fulfillmentCases.overdueSince)));
  for (const c of open) {
    if (!isOverdue({ status: c.status as FulfillmentStatus, dueAt: c.dueAt }, now)) continue;
    await db.update(fulfillmentCases).set({ overdueSince: now }).where(eq(fulfillmentCases.id, c.id));
    await db.insert(fulfillmentEvents).values({ caseId: c.id, type: "overdue", actorType: "system", safeMetadata: { dueAt: c.dueAt?.toISOString() }, createdAt: now });
    await notify(db, await fulfillmentTeam(db, c.businessId), { type: "fulfillment.overdue", title: "A prize is overdue", body: "Deliver it or update the winner — repeated overdue prizes pause new competitions.", link: `/studio/${c.businessId}/fulfillment?view=overdue`, dedupeKey: `overdue:${c.id}` });
    await notify(db, await staffUsers(db), { type: "ops.overdue", title: "Overdue prize", body: `Case ${c.id.slice(0, 8)}`, link: "/admin/fulfillment?view=overdue", dedupeKey: `ops-overdue:${c.id}` });
    await notify(db, [c.winnerUserId], { type: "prize.delayed", title: "Your prize is running late", body: "We've told the sponsor. You can report a problem from your rewards page.", link: "/me/rewards", dedupeKey: `delayed:${c.id}` });
    touched.add(c.businessId);
  }

  // 4. Auto-close delivered cases after the dispute window
  const closeBefore = new Date(now.getTime() - AUTO_CLOSE_DAYS * DAY);
  const closable = await db.select().from(fulfillmentCases).where(and(eq(fulfillmentCases.status, "delivered"), lt(fulfillmentCases.deliveredAt, closeBefore)));
  for (const c of closable) { await transition(db, c, "auto_close", "system", null, { patch: { closedAt: now }, now }).catch(() => {}); touched.add(c.businessId); }

  // 5. Purge sensitive claim data after retention
  const purgeBefore = new Date(now.getTime() - CLAIM_DATA_RETENTION_DAYS * DAY);
  const purgeable = await db.select({ id: fulfillmentCases.id }).from(fulfillmentCases)
    .where(or(and(eq(fulfillmentCases.status, "closed"), lt(fulfillmentCases.closedAt, purgeBefore)), and(inArray(fulfillmentCases.status, ["expired", "cancelled"]), lt(fulfillmentCases.updatedAt, purgeBefore))));
  if (purgeable.length) {
    await db.update(fulfillmentPrivate).set({ ciphertext: null, purgedAt: now }).where(and(inArray(fulfillmentPrivate.caseId, purgeable.map((p) => p.id)), isNull(fulfillmentPrivate.purgedAt)));
  }

  for (const b of touched) await applyEscalation(db, b, now);
  return { expired: expiring.length, reminded: remind.length, closed: closable.length };
}

export function caseOwnerGuard(c: FulfillmentCase, userId: string) {
  if (c.winnerUserId !== userId) throw forbidden();
}

