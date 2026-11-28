import { businessFulfillmentMetrics, businesses, competitions, fulfillmentCases, fulfillmentEvents, userProfiles } from "@vybe/db";
import { deliveryDue, resolveSchema, type FulfillmentStatus } from "@vybe/domain";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { mediaUrl } from "../../lib/media-url";
import { requireStaff } from "../admin";
import type { ModulePlugin } from "../types";
import { applyEscalation, fulfillmentTeam, notify, transition } from "./service";

const idParam = z.object({ id: z.string().uuid() });

/** VYBE operations: dispute review, overdue queue and frozen sponsors. Staff only (404 otherwise). */
export const fulfillmentAdminRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/admin/fulfillment", { schema: { tags: ["admin"], querystring: z.object({ view: z.enum(["disputes", "overdue", "frozen"]).default("disputes") }) } }, async (req) => {
    requireStaff(req);
    const counts = {
      disputes: (await db.select({ id: fulfillmentCases.id }).from(fulfillmentCases).where(eq(fulfillmentCases.status, "disputed"))).length,
      overdue: (await db.select({ id: fulfillmentCases.id }).from(fulfillmentCases).where(and(isNotNull(fulfillmentCases.overdueSince), inArray(fulfillmentCases.status, ["claimed", "preparing", "shipped"])))).length,
      frozen: (await db.select({ id: businesses.id }).from(businesses).where(isNotNull(businesses.competitionsFrozenAt))).length,
    };
    if (req.query.view === "frozen") {
      const rows = await db.select({ b: businesses, m: businessFulfillmentMetrics }).from(businesses)
        .leftJoin(businessFulfillmentMetrics, eq(businessFulfillmentMetrics.businessId, businesses.id))
        .where(isNotNull(businesses.competitionsFrozenAt)).orderBy(desc(businesses.competitionsFrozenAt));
      return { counts, businesses: rows.map(({ b, m }) => ({ id: b.id, name: b.name, slug: b.slug, frozenAt: b.competitionsFrozenAt, reason: b.competitionsFrozenReason, metrics: m })), cases: [] };
    }
    const where = req.query.view === "disputes"
      ? eq(fulfillmentCases.status, "disputed")
      : and(isNotNull(fulfillmentCases.overdueSince), inArray(fulfillmentCases.status, ["claimed", "preparing", "shipped"]));
    const rows = await db.select({ c: fulfillmentCases, b: businesses, comp: competitions.title, winner: userProfiles.displayName, handle: userProfiles.handle })
      .from(fulfillmentCases).innerJoin(businesses, eq(businesses.id, fulfillmentCases.businessId))
      .innerJoin(competitions, eq(competitions.id, fulfillmentCases.competitionId))
      .leftJoin(userProfiles, eq(userProfiles.userId, fulfillmentCases.winnerUserId))
      .where(where).orderBy(asc(req.query.view === "disputes" ? fulfillmentCases.disputeOpenedAt : fulfillmentCases.overdueSince)).limit(100);
    const events = rows.length ? await db.select().from(fulfillmentEvents).where(inArray(fulfillmentEvents.caseId, rows.map((r) => r.c.id))).orderBy(asc(fulfillmentEvents.createdAt)) : [];
    return {
      counts, businesses: [],
      cases: rows.map(({ c, b, comp, winner, handle }) => ({
        id: c.id, status: c.status, method: c.method, kind: c.kind, evidenceLevel: c.evidenceLevel, dueAt: c.dueAt, deliveredAt: c.deliveredAt, overdueSince: c.overdueSince,
        carrier: c.carrier, trackingNumber: c.trackingNumber,
        dispute: c.disputeReason ? { reason: c.disputeReason, details: c.disputeDetails, openedAt: c.disputeOpenedAt } : null,
        business: { id: b.id, name: b.name, slug: b.slug }, competitionTitle: comp, winner: { displayName: winner, handle },
        events: events.filter((e) => e.caseId === c.id).map((e) => ({ type: e.type, actorType: e.actorType, toStatus: e.toStatus, at: e.createdAt, metadata: e.safeMetadata, evidenceUrl: e.evidenceAssetId ? mediaUrl(e.evidenceAssetId) : null })),
      })),
    };
  });

  app.post("/admin/fulfillment/:id/resolve", { schema: { tags: ["admin"], params: idParam, body: resolveSchema } }, async (req) => {
    const staff = requireStaff(req);
    const [c] = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.id, req.params.id)).limit(1);
    if (!c) throw notFound("Case");
    if (c.status !== "disputed") throw conflict("Only disputed prizes can be resolved here.");
    const now = new Date();
    const { outcome, note } = req.body;
    const base = { disputeResolution: outcome, resolvedBy: staff.id, resolvedAt: now };
    let to: FulfillmentStatus;
    let patch: Partial<typeof fulfillmentCases.$inferInsert>;
    if (outcome === "redeliver") {
      to = "preparing";
      patch = { ...base, dueAt: deliveryDue(now, Math.max(7, Math.min(c.deliveryDays, 30))), overdueSince: null, deliveredAt: null, evidenceLevel: null };
    } else if (outcome === "sponsor_at_fault_closed") {
      to = "cancelled";
      patch = { ...base, closedAt: now };
    } else {
      to = "closed";
      patch = { ...base, closedAt: now, deliveredAt: c.deliveredAt ?? now, evidenceLevel: "platform_reviewed" };
    }
    const updated = await transition(db, c, "resolve", "staff", staff.id, { to, patch, metadata: { outcome, note }, now });
    const winnerMsg: Record<typeof outcome, string> = {
      delivered_confirmed: "VYBE reviewed the evidence and confirmed delivery.",
      redeliver: "VYBE upheld your report. The sponsor must deliver your prize again.",
      sponsor_at_fault_closed: "VYBE upheld your report against the sponsor and closed the case. Contact support about remedies.",
      winner_claim_rejected: "VYBE reviewed the evidence and closed your report.",
    };
    await notify(db, [c.winnerUserId], { type: "prize.dispute_resolved", title: "Your prize report was reviewed", body: winnerMsg[outcome], link: "/me/rewards", dedupeKey: `resolved:${c.id}:${now.getTime()}` });
    await notify(db, await fulfillmentTeam(db, c.businessId), { type: "fulfillment.dispute_resolved", title: "VYBE resolved a prize dispute", body: `Outcome: ${outcome.replace(/_/g, " ")}.`, link: `/studio/${c.businessId}/fulfillment`, dedupeKey: `resolved-biz:${c.id}:${now.getTime()}` });
    await audit(db, req, { action: "fulfillment.dispute_resolved", targetType: "fulfillment_case", targetId: c.id, businessId: c.businessId, metadata: { outcome } });
    await applyEscalation(db, c.businessId, now);
    return { status: updated.status };
  });

  app.post("/admin/businesses/:id/unfreeze", { schema: { tags: ["admin"], params: idParam, body: z.object({ note: z.string().trim().min(10).max(1000) }) } }, async (req) => {
    requireStaff(req);
    const [b] = await db.select().from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b) throw notFound("Business");
    if (!b.competitionsFrozenAt) throw conflict("This business isn't frozen.");
    await db.update(businesses).set({ competitionsFrozenAt: null, competitionsFrozenReason: null }).where(eq(businesses.id, b.id));
    await notify(db, await fulfillmentTeam(db, b.id), { type: "business.unfrozen", title: "You can create competitions again", body: req.body.note, link: `/studio/${b.id}/competitions`, dedupeKey: `unfrozen:${b.id}:${Date.now()}` });
    await audit(db, req, { action: "business.competitions_unfrozen", targetType: "business", targetId: b.id, businessId: b.id, metadata: { note: req.body.note } });
    return { ok: true };
  });
};
