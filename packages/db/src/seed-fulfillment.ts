/**
 * Prize fulfilment demo data (Milestone 5).
 *  - Every published competition gets prize reservations + an obligations-ledger row per prize/reward.
 *  - Trail Story Challenge (finalized) gets a fulfilment case per award, spread across the lifecycle:
 *      1st place  → closed, carrier-confirmed then winner-confirmed (verified)
 *      2nd place  → shipped with tracking (use the dev carrier simulator to deliver it)
 *      3rd place  → waiting for the winner to claim
 *      rewards    → code issued (sponsor-reported), disputed, overdue, unclaimed
 * Claim data (addresses, codes) is encrypted exactly as the API stores it.
 */
import { ordinal } from "@vybe/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./client";
import { encryptJson } from "./crypto";
import {
  businessFulfillmentMetrics, businessMembers, businesses, competitionAwards, competitionEntries, competitionPrizes, competitionResults, competitions,
  fulfillmentCases, fulfillmentEvents, fulfillmentPrivate, notifications, participantRewards, prizeReservations, regions, rewardLiabilityLedger,
  userProfiles, users, winnerPublications,
} from "./schema";

const H = 3_600_000;
const D = 24 * H;

type Status = "claim_pending" | "claimed" | "preparing" | "shipped" | "delivered" | "closed" | "disputed";

export async function seedFulfillment(db: Db, log: (m: string) => void) {
  const now = Date.now();
  const published = await db.select().from(competitions).where(inArray(competitions.status, ["scheduled", "active", "finalized"]));
  const staff = (await db.select({ id: users.id }).from(users).where(inArray(users.platformRole, ["moderator", "admin"]))).map((u) => u.id);

  // ── Reservations + ledger for every published competition ──
  for (const c of published) {
    const prizes = await db.select().from(competitionPrizes).where(eq(competitionPrizes.competitionId, c.id));
    for (const p of prizes) {
      await db.insert(prizeReservations).values({
        competitionId: c.id, prizeId: p.id, quantityReserved: p.quantity, assuranceType: p.riskTier === "low" ? "declaration" : "evidence_and_review",
        assuranceStatus: p.assuranceStatus === "verified" ? "verified" : "declared", verifiedBy: p.assuranceStatus === "verified" ? staff[0] ?? null : null,
        verifiedAt: p.assuranceStatus === "verified" ? c.publishedAt : null, createdAt: c.publishedAt ?? new Date(now),
      });
      await db.insert(rewardLiabilityLedger).values({
        competitionId: c.id, businessId: c.businessId, prizeId: p.id, rewardKind: "prize", label: p.rank ? `${ordinal(p.rank)} place — ${p.title}` : `${p.awardName} — ${p.title}`,
        expectedQuantity: p.quantity, reservedQuantity: p.quantity, unitValueMinor: p.valueMinor, currency: c.currency,
      });
    }
    const [r] = await db.select().from(participantRewards).where(eq(participantRewards.competitionId, c.id));
    if (r) {
      await db.insert(prizeReservations).values({
        competitionId: c.id, rewardId: r.id, quantityReserved: r.cap, assuranceType: r.riskTier === "low" ? "declaration" : "evidence_and_review",
        assuranceStatus: r.assuranceStatus === "verified" ? "verified" : "declared", verifiedBy: r.assuranceStatus === "verified" ? staff[0] ?? null : null,
        verifiedAt: r.assuranceStatus === "verified" ? c.publishedAt : null,
      });
      await db.insert(rewardLiabilityLedger).values({
        competitionId: c.id, businessId: c.businessId, rewardId: r.id, rewardKind: "participant_reward", label: `Every eligible finisher — ${r.title}`,
        expectedQuantity: r.cap, reservedQuantity: r.cap, unitValueMinor: r.unitValueMinor, currency: c.currency,
      });
    }
  }

  // ── Cases for finalized competitions ──
  let caseCount = 0;
  for (const comp of published.filter((c) => c.status === "finalized")) {
    const F = comp.finalizedAt!.getTime();
    const [biz] = await db.select().from(businesses).where(eq(businesses.id, comp.businessId));
    const team = (await db.select({ userId: businessMembers.userId }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, comp.businessId), inArray(businessMembers.role, ["owner", "admin", "manager", "support_agent"])))).map((m) => m.userId);
    const awards = await db.select().from(competitionAwards).where(eq(competitionAwards.competitionId, comp.id));
    const prizes = await db.select().from(competitionPrizes).where(eq(competitionPrizes.competitionId, comp.id));
    const [reward] = await db.select().from(participantRewards).where(eq(participantRewards.competitionId, comp.id));
    const results = await db.select().from(competitionResults).where(eq(competitionResults.competitionId, comp.id));

    // Prize scenarios by rank; reward scenarios in award order.
    const prizePlan: Record<number, Status> = { 1: "closed", 2: "shipped", 3: "claim_pending" };
    const rewardPlan: Status[] = ["delivered", "disputed", "claimed", "claim_pending"];
    let rewardIdx = 0;

    for (const a of awards.sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())) {
      const prize = a.prizeId ? prizes.find((p) => p.id === a.prizeId)! : null;
      const status: Status = prize ? prizePlan[prize.rank ?? 3] ?? "claim_pending" : rewardPlan[rewardIdx++ % rewardPlan.length]!;
      const method = prize?.fulfillmentMethod ?? reward!.fulfillmentMethod;
      const deliveryDays = prize?.deliveryDays ?? reward!.deliveryDays;
      const [u] = await db.select().from(users).where(eq(users.id, a.userId));
      const [profile] = await db.select().from(userProfiles).where(eq(userProfiles.userId, a.userId));

      const t = { claimed: F + 6 * H, prepared: F + 12 * H, shipped: F + 1 * D, delivered: F + 3 * D, closed: F + 4 * D, disputed: F + 4 * D };
      const reached = (s: Status) => {
        const order: Status[] = ["claim_pending", "claimed", "preparing", "shipped", "delivered", "closed"];
        const target = status === "disputed" ? "delivered" : status;
        return order.indexOf(target) >= order.indexOf(s);
      };
      const isShip = method === "shipping";
      const claimedAt = reached("claimed") ? new Date(t.claimed) : null;
      const dueAt = claimedAt ? new Date(claimedAt.getTime() + deliveryDays * D) : null;
      const deliveredAt = reached("delivered") ? new Date(isShip ? t.delivered : t.shipped) : null;
      const evidence = status === "closed" ? "winner_confirmed" : status === "delivered" || status === "disputed" ? (isShip ? "provider_confirmed" : "sponsor_reported") : null;
      const overdue = status === "claimed" && dueAt && dueAt.getTime() < now;
      const tracking = isShip && reached("shipped") ? `NW${String(prize?.rank ?? 0)}${a.id.replace(/-/g, "").slice(0, 10).toUpperCase()}` : null;

      const [c] = await db.insert(fulfillmentCases).values({
        awardId: a.id, competitionId: comp.id, businessId: comp.businessId, prizeId: prize?.id ?? null, rewardId: prize ? null : reward!.id,
        winnerUserId: a.userId, kind: a.kind, method, deliveryDays, status, evidenceLevel: evidence,
        claimDeadline: new Date(F + (prize?.claimWindowDays ?? 30) * D), claimedAt, dueAt,
        preparedAt: isShip && reached("preparing") ? new Date(t.prepared) : null, shippedAt: tracking ? new Date(t.shipped) : null,
        deliveredAt, closedAt: status === "closed" ? new Date(t.closed) : null,
        carrier: tracking ? "DHL Express" : null, trackingNumber: tracking, providerReference: isShip && deliveredAt ? `sim-seed-${a.id.slice(0, 8)}` : null,
        overdueSince: overdue ? new Date(dueAt!.getTime() + H) : null,
        disputeReason: status === "disputed" ? "code_invalid" : null,
        disputeDetails: status === "disputed" ? "The discount code says it has already been used when I try it at checkout." : null,
        disputeOpenedAt: status === "disputed" ? new Date(t.disputed) : null,
        createdAt: new Date(F), updatedAt: new Date(F),
      }).returning();
      caseCount++;

      // Timeline (append-only events)
      const ev = (type: string, actorType: string, toStatus: Status | null, at: number, safeMetadata: Record<string, unknown> = {}, actorId: string | null = null) =>
        db.insert(fulfillmentEvents).values({ caseId: c!.id, type, actorType, actorId, toStatus, safeMetadata, createdAt: new Date(at) });
      await ev("awarded", "system", "claim_pending", F, { kind: a.kind });
      if (claimedAt) await ev("claim", "winner", "claimed", t.claimed, { eligibilityRechecked: true }, a.userId);
      if (isShip && reached("preparing")) await ev("prepare", "business", "preparing", t.prepared, {}, biz!.ownerUserId);
      if (tracking) await ev("ship", "business", "shipped", t.shipped, { carrier: "DHL Express" }, biz!.ownerUserId);
      if (!isShip && deliveredAt) await ev("issue_code", "business", "delivered", t.shipped, { codeIssued: true }, biz!.ownerUserId);
      if (isShip && deliveredAt) await ev("carrier_delivered", "provider", "delivered", t.delivered, { carrierEvent: `sim-seed-${a.id.slice(0, 8)}` });
      if (status === "closed") await ev("confirm_receipt", "winner", "closed", t.closed, {}, a.userId);
      if (status === "disputed") await ev("dispute", "winner", "disputed", t.disputed, { reason: "code_invalid", previousStatus: "delivered" }, a.userId);
      if (overdue) await ev("overdue", "system", null, dueAt!.getTime() + H, { dueAt: dueAt!.toISOString() });

      // Encrypted claim data
      if (claimedAt) {
        const priv: Record<string, unknown> = isShip
          ? { shipping: { fullName: profile?.displayName ?? "Winner", line1: "12 Demo Street", line2: "Flat 3", city: u!.country === "GB" ? "Manchester" : u!.country === "DE" ? "Berlin" : "Portland", region: "", postalCode: u!.country === "GB" ? "M1 1AA" : u!.country === "DE" ? "10115" : "97201", country: u!.country, phone: "+00 0000 000000" } }
          : { deliveryEmail: u!.email };
        if (!isShip && deliveredAt) Object.assign(priv, { code: `TRAIL15-${a.id.slice(0, 6).toUpperCase()}`, codeInstructions: "Enter at checkout on northwindoutdoor.example. Single use." });
        await db.insert(fulfillmentPrivate).values({ caseId: c!.id, ciphertext: encryptJson(priv) });
      }

      // Ledger: issued for every case; fulfilled once delivered.
      const ledgerWhere = prize ? eq(rewardLiabilityLedger.prizeId, prize.id) : eq(rewardLiabilityLedger.rewardId, reward!.id);
      await db.update(rewardLiabilityLedger).set({
        issuedQuantity: sql`${rewardLiabilityLedger.issuedQuantity} + 1`,
        fulfilledQuantity: deliveredAt ? sql`${rewardLiabilityLedger.fulfilledQuantity} + 1` : rewardLiabilityLedger.fulfilledQuantity,
      }).where(ledgerWhere);

      // Public listing (prizes only; consent from the entry; 1st place chose region-level location)
      if (prize) {
        const [entry] = await db.select().from(competitionEntries).where(eq(competitionEntries.id, a.entryId));
        const result = results.find((r) => r.entryId === a.entryId);
        const [region] = prize.rank === 1 ? await db.select().from(regions).where(eq(regions.countryCode, u!.country)).limit(1) : [];
        await db.insert(winnerPublications).values({
          awardId: a.id, caseId: c!.id, competitionId: comp.id, userId: a.userId, consent: !!entry?.publicConsent,
          displayNameSnapshot: profile?.displayName ?? "Winner", locationLevel: region ? "region" : "country", regionId: region?.id ?? null,
          countryCode: u!.country, mediaPermission: !!entry?.publicConsent, rank: prize.rank ?? result?.rank ?? null, publicationStart: new Date(F),
        });
      }

      // Notifications
      const title = prize ? `You won ${ordinal(prize.rank ?? 0)} place in ${comp.title}!` : `You earned ${reward!.title} in ${comp.title}`;
      await db.insert(notifications).values({ userId: a.userId, type: "prize.awarded", title, body: "Open your rewards to claim it.", link: "/me/rewards", dedupeKey: `awarded:${c!.id}`, createdAt: new Date(F), readAt: claimedAt });
      if (status === "disputed") {
        for (const uid of team) await db.insert(notifications).values({ userId: uid, type: "fulfillment.disputed", title: "A winner reported a problem with their prize", body: "VYBE will review it. Add your evidence on the case.", link: `/studio/${comp.businessId}/fulfillment?view=disputed`, dedupeKey: `disputed:${c!.id}:seed`, createdAt: new Date(t.disputed) });
        for (const uid of staff) await db.insert(notifications).values({ userId: uid, type: "ops.dispute", title: "New prize dispute", link: "/admin/fulfillment?view=disputes", dedupeKey: `ops-dispute:${c!.id}:seed`, createdAt: new Date(t.disputed) });
      }
      if (overdue) {
        for (const uid of team) await db.insert(notifications).values({ userId: uid, type: "fulfillment.overdue", title: "A prize is overdue", body: "Deliver it or update the winner — repeated overdue prizes pause new competitions.", link: `/studio/${comp.businessId}/fulfillment?view=overdue`, dedupeKey: `overdue:${c!.id}`, createdAt: new Date(dueAt!.getTime() + H) });
        for (const uid of staff) await db.insert(notifications).values({ userId: uid, type: "ops.overdue", title: "Overdue prize", body: `${biz!.name} · ${comp.title}`, link: "/admin/fulfillment?view=overdue", dedupeKey: `ops-overdue:${c!.id}`, createdAt: new Date(dueAt!.getTime() + H) });
        await db.insert(notifications).values({ userId: a.userId, type: "prize.delayed", title: "Your prize is running late", body: "We've told the sponsor. You can report a problem from your rewards page.", link: "/me/rewards", dedupeKey: `delayed:${c!.id}`, createdAt: new Date(dueAt!.getTime() + H) });
      }
    }

    // Reliability metrics snapshot (the API's fulfilment job recomputes these).
    const cs = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.businessId, comp.businessId));
    const due = cs.filter((x) => x.dueAt && x.dueAt.getTime() <= now);
    await db.insert(businessFulfillmentMetrics).values({
      businessId: comp.businessId, dueCases: due.length, onTime: due.filter((x) => x.deliveredAt && x.deliveredAt <= x.dueAt!).length,
      verifiedCompletions: cs.filter((x) => ["delivered", "closed"].includes(x.status) && x.evidenceLevel && x.evidenceLevel !== "sponsor_reported").length,
      unresolvedOverdue: cs.filter((x) => x.overdueSince).length, openDisputes: cs.filter((x) => x.status === "disputed").length, disputesUpheld90d: 0, computedAt: new Date(now),
    }).onConflictDoNothing();
  }
  log(`Seeded prize reservations + obligations ledger for ${published.length} competitions and ${caseCount} fulfilment cases.`);
}
