import { businesses, competitionPrizes, competitions, participantRewards } from "@vybe/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, invalid, notFound } from "../lib/errors";
import { mediaUrl } from "../lib/media-url";
import { type AnyRequest } from "../lib/session";
import { staffGate } from "../lib/guards";
import { participantPlaces } from "@vybe/domain";
import { loadFull, participantCount, rulesOf, runLaunchCheck, syncClock } from "./competitions/service";
import { createReservations } from "./fulfillment/service";
import type { ModulePlugin } from "./types";

/** Platform staff only. Non-staff get 404 so the admin surface isn't discoverable; MFA required when configured. */
export function requireStaff(req: AnyRequest) {
  return staffGate(req, !!(req.server as unknown as { requireStaffMfa?: boolean }).requireStaffMfa);
}

const idParam = z.object({ id: z.string().uuid() });

export const adminRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/admin/competitions", { schema: { tags: ["admin"], querystring: z.object({ status: z.enum(["review_pending", "live", "all"]).default("review_pending") }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ c: competitions, b: businesses }).from(competitions).innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .where(req.query.status === "review_pending" ? eq(competitions.status, "review_pending") : req.query.status === "live" ? inArray(competitions.status, ["scheduled", "active"]) : undefined)
      .orderBy(asc(competitions.submittedAt)).limit(100);
    const data = [];
    for (const { c, b } of rows) {
      const f = (await loadFull(db, c.id))!;
      const check = await runLaunchCheck(db, f, c.submittedAt ?? new Date());
      const people = await participantCount(db, c.id);
      data.push({
        id: c.id, title: c.title, status: c.status, submittedAt: c.submittedAt, startAt: c.startAt, endAt: c.endAt, currency: c.currency,
        liabilityMinor: c.liabilityMinor, riskTier: c.riskTier, reviewNote: c.reviewNote,
        participants: people, places: participantPlaces(rulesOf(f).entryRules.maxParticipants, people),
        business: { id: b.id, name: b.name, slug: b.slug, verificationStatus: b.verificationStatus, country: b.country },
        liability: check.liability, reviewItems: check.reviewItems,
        prizes: f.prizes.map((p) => ({ id: p.id, title: p.title, rank: p.rank, awardName: p.awardName, prizeType: p.prizeType, valueMinor: p.valueMinor, quantity: p.quantity, riskTier: p.riskTier, assuranceStatus: p.assuranceStatus, fulfillmentMethod: p.fulfillmentMethod })),
        reward: f.reward ? { id: f.reward.id, title: f.reward.title, cap: f.reward.cap, inventoryCommitted: f.reward.inventoryCommitted, unitValueMinor: f.reward.unitValueMinor, riskTier: f.reward.riskTier, assuranceStatus: f.reward.assuranceStatus } : null,
        evidence: f.evidence.map((e) => ({ id: e.id, prizeId: e.prizeId, rewardId: e.rewardId, evidenceType: e.evidenceType, note: e.note, createdAt: e.createdAt, url: mediaUrl(e.mediaAssetId) })),
      });
    }
    return { data };
  });

  app.post("/admin/competitions/:id/review", {
    schema: {
      tags: ["admin"], params: idParam,
      body: z.object({
        decision: z.enum(["approve", "reject"]),
        note: z.string().trim().max(1000).default(""),
        rejectTargets: z.array(z.string()).max(30).default([]), // prize ids and/or "reward"
      }),
    },
  }, async (req) => {
    const staff = requireStaff(req);
    const f = await loadFull(db, req.params.id);
    if (!f) throw notFound("Competition");
    if (f.c.status !== "review_pending") throw conflict("This competition isn't waiting for review.");
    const now = new Date();

    if (req.body.decision === "reject") {
      if (req.body.note.length < 10) throw invalid("Tell the business what to fix.", [{ path: "note", message: "Required" }]);
      await db.transaction(async (tx) => {
        const prizeIds = req.body.rejectTargets.filter((t) => t !== "reward");
        if (prizeIds.length) await tx.update(competitionPrizes).set({ assuranceStatus: "rejected", assuranceNote: req.body.note }).where(and(eq(competitionPrizes.competitionId, f.c.id), inArray(competitionPrizes.id, prizeIds)));
        if (req.body.rejectTargets.includes("reward") && f.reward) await tx.update(participantRewards).set({ assuranceStatus: "rejected", assuranceNote: req.body.note }).where(eq(participantRewards.id, f.reward.id));
        await tx.update(competitions).set({ status: "draft", reviewNote: req.body.note, reviewedBy: staff.id, reviewedAt: now }).where(eq(competitions.id, f.c.id));
      });
      await audit(db, req, { action: "competition.review_rejected", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { targets: req.body.rejectTargets } });
      return { status: "draft" };
    }

    // Approve: every item awaiting review must have evidence; verify them all.
    if (f.prizes.some((p) => p.assuranceStatus === "none" && p.riskTier !== "low") || (f.reward && f.reward.assuranceStatus === "none" && f.reward.riskTier !== "low")) {
      throw conflict("Some prizes still have no evidence. Reject and ask the business for it.");
    }
    if (!f.c.endAt || f.c.endAt <= now) throw conflict("The end date has passed. Reject so the business can reschedule.");
    const status = f.c.startAt! <= now ? "active" : "scheduled";
    await db.transaction(async (tx) => {
      await tx.update(competitionPrizes).set({ assuranceStatus: "verified", assuranceNote: req.body.note || null }).where(and(eq(competitionPrizes.competitionId, f.c.id), eq(competitionPrizes.assuranceStatus, "evidence_submitted")));
      if (f.reward && f.reward.assuranceStatus === "evidence_submitted") await tx.update(participantRewards).set({ assuranceStatus: "verified" }).where(eq(participantRewards.id, f.reward.id));
      await tx.update(competitions).set({ status, publishedAt: now, reviewNote: req.body.note || null, reviewedBy: staff.id, reviewedAt: now }).where(eq(competitions.id, f.c.id));
    });
    await createReservations(db, (await loadFull(db, f.c.id))!, staff.id);
    const [fresh] = await db.select().from(competitions).where(eq(competitions.id, f.c.id));
    await syncClock(db, fresh!, now);
    await audit(db, req, { action: "competition.review_approved", targetType: "competition", targetId: f.c.id, businessId: f.c.businessId, metadata: { status } });
    return { status };
  });
};
