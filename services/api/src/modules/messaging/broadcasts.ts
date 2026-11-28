import { broadcasts, businesses, competitions, jobs } from "@vybe/db";
import {
  BROADCAST_LIMITS, broadcastSchema, businessSendCheck, SUPPRESSION_LABEL, type SuppressionReason,
} from "@vybe/domain";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { enqueue } from "../../lib/jobs";
import { requireBusinessAccess } from "../../lib/session";
import { requireStepUp } from "../../lib/guards";
import type { ModulePlugin } from "../types";
import { basisFor, businessSendCounts, computeAudience, refreshBroadcastStats } from "./broadcast-service";

const idParam = z.object({ id: z.string().uuid() });

/**
 * Audience broadcasts. Safeguards are server-side and shown before sending: consent basis, audience estimate,
 * suppression breakdown, per-business send limits, per-recipient frequency caps and quiet hours (email).
 */
export const broadcastRoutes: ModulePlugin = async (app, { db, services }) => {
  async function validate(businessId: string, body: z.infer<typeof broadcastSchema>) {
    if (body.audience.kind === "competition_participants") {
      const [c] = await db.select({ id: competitions.id, status: competitions.status }).from(competitions)
        .where(and(eq(competitions.id, body.audience.competitionId), eq(competitions.businessId, businessId))).limit(1);
      if (!c) throw invalid("Choose one of your competitions", [{ path: "audience.competitionId", message: "Not found" }]);
    }
  }
  function limitsView(counts: { day: number; week: number }) {
    return {
      perBusinessPerDay: BROADCAST_LIMITS.perBusinessPerDay, perBusinessPerWeek: BROADCAST_LIMITS.perBusinessPerWeek,
      usedToday: counts.day, usedThisWeek: counts.week,
      perRecipientPerBusinessPerWeek: BROADCAST_LIMITS.perRecipientPerBusinessPerWeek,
      unverifiedRecipientCap: BROADCAST_LIMITS.unverifiedRecipientCap,
    };
  }
  const suppressionView = (s: Partial<Record<SuppressionReason, number>>) =>
    Object.entries(s).filter(([, n]) => n).map(([reason, count]) => ({ reason, label: SUPPRESSION_LABEL[reason as SuppressionReason], count }));

  app.get("/businesses/:id/broadcasts", { schema: { tags: ["broadcasts"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "audience.broadcast");
    const rows = await db.select().from(broadcasts).where(eq(broadcasts.businessId, access.businessId)).orderBy(desc(broadcasts.scheduledAt)).limit(100);
    const comps = await db.select({ id: competitions.id, title: competitions.title, status: competitions.status }).from(competitions)
      .where(and(eq(competitions.businessId, access.businessId), inArray(competitions.status, ["active", "submission_closed", "judging", "finalized"]))).orderBy(desc(competitions.createdAt));
    return {
      data: rows.map((b) => ({ ...b, suppressed: suppressionView(b.suppressed) })),
      limits: limitsView(await businessSendCounts(db, access.businessId, new Date())),
      competitions: comps,
      verified: access.business.verificationStatus === "verified",
    };
  });

  /** Pre-send estimate. Counts only — never lists individual followers. */
  app.post("/businesses/:id/broadcasts/estimate", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["broadcasts"], params: idParam, body: broadcastSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "audience.broadcast");
    await validate(access.businessId, req.body);
    const at = req.body.scheduledAt ? new Date(req.body.scheduledAt) : new Date();
    const r = await computeAudience(db, access.businessId, req.body.audience, new Date());
    const counts = await businessSendCounts(db, access.businessId, at);
    const send = businessSendCheck(counts.day, counts.week);
    return {
      consentBasis: basisFor(req.body.audience), segment: r.segment, eligible: r.eligible.length, suppressed: suppressionView(r.suppressed),
      limits: limitsView(counts), canSend: send.ok && r.eligible.length > 0, blockedReason: send.ok ? (r.eligible.length ? null : "Nobody in this audience can receive it right now.") : send.reason,
      quietHours: "In-app updates arrive silently right away. Email copies (only for people who opted in to email) wait until each person's quiet hours end.",
    };
  });

  app.post("/businesses/:id/broadcasts", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["broadcasts"], params: idParam, body: broadcastSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "audience.broadcast");
    requireStepUp(req);
    if (access.business.status !== "active") throw forbidden("Your business can't send broadcasts right now.");
    await validate(access.businessId, req.body);
    const now = new Date();
    const at = req.body.scheduledAt ? new Date(req.body.scheduledAt) : now;
    if (at.getTime() < now.getTime() - 60_000) throw invalid("Choose a time in the future", [{ path: "scheduledAt", message: "In the past" }]);
    if (at.getTime() > now.getTime() + 30 * 86_400_000) throw invalid("Schedule up to 30 days ahead", [{ path: "scheduledAt", message: "Too far ahead" }]);
    const verdict = await services.moderation.reviewText(`${req.body.title}\n${req.body.body}`);
    if (verdict.status !== "approved") throw invalid("This message goes against our advertising and community guidelines. Edit it and try again.");
    const est = await computeAudience(db, access.businessId, req.body.audience, now);
    if (!est.eligible.length) throw conflict("Nobody in this audience can receive it right now.");

    const created = await db.transaction(async (tx) => {
      // Serialise sends per business so two editors can't both squeeze under the limit.
      await tx.execute(sql`select id from ${businesses} where id = ${access.businessId} for update`);
      const counts = await businessSendCounts(tx, access.businessId, at);
      const check = businessSendCheck(counts.day, counts.week);
      if (!check.ok) throw conflict(check.reason);
      const [b] = await tx.insert(broadcasts).values({
        businessId: access.businessId, createdBy: req.user!.id, type: req.body.type, title: req.body.title, body: req.body.body, link: req.body.link ?? null,
        audience: req.body.audience as unknown as Record<string, unknown>, consentBasis: basisFor(req.body.audience), status: "scheduled", scheduledAt: at,
        eligibleCount: est.eligible.length, suppressed: est.suppressed as Record<string, number>,
      }).returning();
      await enqueue(tx, "broadcast.send", { broadcastId: b!.id }, { runAt: at, dedupeKey: `broadcast:${b!.id}`, maxAttempts: 5 });
      return b!;
    });
    await audit(db, req, { action: "broadcast.scheduled", targetType: "broadcast", targetId: created.id, businessId: access.businessId, metadata: { type: created.type, consentBasis: created.consentBasis, estimate: est.eligible.length, scheduledAt: at.toISOString() } });
    return reply.status(201).send({ broadcast: created });
  });

  app.post("/broadcasts/:id/cancel", { schema: { tags: ["broadcasts"], params: idParam } }, async (req) => {
    const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, req.params.id)).limit(1);
    if (!b) throw notFound("Broadcast");
    await requireBusinessAccess(db, req, b.businessId, "audience.broadcast");
    const res = await db.update(broadcasts).set({ status: "cancelled" }).where(and(eq(broadcasts.id, b.id), eq(broadcasts.status, "scheduled"))).returning();
    if (!res.length) throw conflict("Only scheduled broadcasts that haven't started can be cancelled.");
    await db.update(jobs).set({ status: "done", lastError: "cancelled" }).where(and(eq(jobs.dedupeKey, `broadcast:${b.id}`), eq(jobs.status, "queued")));
    await audit(db, req, { action: "broadcast.cancelled", targetType: "broadcast", targetId: b.id, businessId: b.businessId });
    return { status: "cancelled" };
  });

  app.get("/broadcasts/:id", { schema: { tags: ["broadcasts"], params: idParam } }, async (req) => {
    const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, req.params.id)).limit(1);
    if (!b) throw notFound("Broadcast");
    await requireBusinessAccess(db, req, b.businessId, "audience.broadcast");
    if (b.status === "sent") await refreshBroadcastStats(db, b);
    const [fresh] = await db.select().from(broadcasts).where(eq(broadcasts.id, b.id));
    return { broadcast: { ...fresh!, suppressed: suppressionView(fresh!.suppressed) } };
  });
};
