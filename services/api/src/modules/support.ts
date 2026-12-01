/**
 * Support & Dispute Center: one case model for orders, bookings, campaigns, competitions, prizes, accounts and safety.
 * Customers open cases; the responsible business answers its own cases; VYBE staff handle platform cases and escalations.
 * Every state change is an event row (immutable history) and staff actions are audited.
 */
import {
  achievementAwards, adCampaigns, businessMembers, businesses, collaborations, communities, competitionEntries, competitions, fulfillmentCases, liveEvents, mediaAssets, products, supportCaseEvents, supportCases,
  userProfiles, videos, type SupportCase,
} from "@vybe/db";
import {
  canSupport, customerCanEscalate, effectivePermissions, openSupportCaseSchema, SUPPORT_CATEGORY_INFO, SUPPORT_STATUS_LABELS,
  statusAfterReply, supportActionSchema, supportReference, supportReplySchema, supportResolveSchema,
  type PermissionOverrides, type SupportAction, type SupportCategory, type SupportLinkType, type SupportSide, type SupportStatus,
} from "@vybe/domain";
import { and, asc, desc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { mediaUrl } from "../lib/media-url";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest, type SessionUser } from "../lib/session";
import { requireStaff } from "./admin";
import { isPublic } from "./catalog/service";
import type { ModulePlugin } from "./types";
import { publicEligibility, videoSelect } from "./videos/query";

const idParam = z.object({ id: z.string().uuid() });
const HOUR = 3_600_000;
const REOPEN_DAYS = 14;
/** Business roles that answer support cases. */
const answers = (perms: Set<string>) => perms.has("inbox.reply") || perms.has("fulfillment.manage");

export const supportRoutes: ModulePlugin = async (app, { db }) => {
  type Db = typeof db;

  /** Which business (if any) a linked item belongs to — and whether this person may raise a case about it. */
  async function resolveLink(user: SessionUser, type: SupportLinkType, id: string): Promise<{ businessId: string | null; label: string }> {
    switch (type) {
      case "product": {
        const [p] = await db.select({ p: products, status: businesses.status }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId)).where(eq(products.id, id));
        if (!p || !isPublic(p.p, p.status)) throw notFound("Product");
        return { businessId: p.p.businessId, label: p.p.title };
      }
      case "competition": {
        const [c] = await db.select().from(competitions).where(eq(competitions.id, id));
        if (!c || ["draft", "review_pending"].includes(c.status)) throw notFound("Competition");
        return { businessId: c.businessId, label: c.title };
      }
      case "fulfillment_case": {
        // Prize cases: only the winner can raise one.
        const [f] = await db.select().from(fulfillmentCases).where(eq(fulfillmentCases.id, id));
        if (!f || f.winnerUserId !== user.id) throw notFound("Prize");
        return { businessId: f.businessId, label: "Prize" };
      }
      case "ad_campaign": {
        const [a] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
        if (!a || !["active", "paused", "completed"].includes(a.status)) throw notFound("Campaign");
        return { businessId: a.businessId, label: a.name };
      }
      case "video": {
        const [v] = await videoSelect(db).where(and(eq(videos.id, id), publicEligibility(user, user.country))).limit(1);
        if (!v) throw notFound("Video");
        return { businessId: v.v.businessId, label: v.v.caption.slice(0, 60) || "Video" };
      }
      case "live_event": {
        const [l] = await db.select().from(liveEvents).where(eq(liveEvents.id, id));
        if (!l) throw notFound("Live event");
        return { businessId: l.businessId, label: l.title };
      }
      case "collaboration": {
        // Either party can raise a dispute: the creator, or a member of the business.
        const [c] = await db.select().from(collaborations).where(eq(collaborations.id, id));
        if (!c) throw notFound("Collaboration");
        const [m] = c.creatorId === user.id ? [true] : await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
        if (!m) throw notFound("Collaboration");
        return { businessId: c.businessId, label: c.title };
      }
      case "achievement": {
        // Appeals about your own achievements (or your business's). VYBE handles these, never the business.
        const [a] = await db.select().from(achievementAwards).where(eq(achievementAwards.id, id));
        if (!a) throw notFound("Achievement");
        if (a.subjectType === "user" && a.subjectId !== user.id) throw notFound("Achievement");
        if (a.subjectType === "business") {
          const [m] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, a.subjectId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
          if (!m) throw notFound("Achievement");
        }
        return { businessId: null, label: `Achievement: ${a.code.replace(/_/g, " ")}` };
      }
      case "community": {
        const [c] = await db.select().from(communities).where(eq(communities.id, id));
        if (!c) throw notFound("Community");
        return { businessId: null, label: c.name };
      }
    }
  }

  async function checkEvidence(user: SessionUser, ids: string[]) {
    if (!ids.length) return;
    const rows = await db.select().from(mediaAssets).where(inArray(mediaAssets.id, ids));
    if (rows.length !== new Set(ids).size || rows.some((a) => a.ownerUserId !== user.id || a.kind !== "image" || a.status !== "ready")) {
      throw invalid("Evidence must be images you uploaded.", [{ path: "evidenceAssetIds", message: "Upload images first" }]);
    }
  }

  async function responders(businessId: string) {
    const rows = await db.select({ userId: businessMembers.userId, role: businessMembers.role, overrides: businessMembers.permissionOverrides })
      .from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.status, "active")));
    return rows.filter((r) => answers(effectivePermissions(r.role, r.overrides as PermissionOverrides | null) as Set<string>)).map((r) => r.userId);
  }

  /** The caller's side on this case, or 404 if they're not a party. */
  async function sideOf(req: AnyRequest, c: SupportCase): Promise<SupportSide> {
    const user = requireUser(req);
    if (c.openedBy === user.id) return "customer";
    if (c.businessId && c.responsibility === "business") {
      const [m] = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")));
      if (m && answers(effectivePermissions(m.role, m.permissionOverrides as PermissionOverrides | null) as Set<string>)) return "business";
    }
    if (user.platformRole === "moderator" || user.platformRole === "admin") {
      requireStaff(req); // staff MFA gate applies to case work
      return "staff";
    }
    throw notFound("Case");
  }

  async function loadCase(id: string) {
    const [c] = await db.select().from(supportCases).where(eq(supportCases.id, id));
    if (!c) throw notFound("Case");
    return c;
  }

  function allowedActions(c: SupportCase, side: SupportSide) {
    const status = c.status as SupportStatus;
    const acts: SupportAction[] = (["reply", "request_info", "resolve", "reopen", "close"] as SupportAction[]).filter((a) => canSupport(a, status, side));
    if (acts.includes("reopen") && c.resolvedAt && Date.now() - c.resolvedAt.getTime() > REOPEN_DAYS * 24 * HOUR) acts.splice(acts.indexOf("reopen"), 1);
    if (side === "customer" && canSupport("escalate", status, side) && customerCanEscalate({ status, responsibility: c.responsibility, respondBy: c.respondBy })) acts.push("escalate");
    if (side === "business" && canSupport("escalate", status, side)) acts.push("escalate");
    return acts;
  }

  async function caseView(c: SupportCase, side: SupportSide) {
    const events = await db.select({ e: supportCaseEvents, name: userProfiles.displayName }).from(supportCaseEvents)
      .leftJoin(userProfiles, eq(userProfiles.userId, supportCaseEvents.actorUserId))
      .where(and(eq(supportCaseEvents.caseId, c.id), side === "staff" ? undefined : eq(supportCaseEvents.internal, false)))
      .orderBy(asc(supportCaseEvents.createdAt));
    const [biz] = c.businessId ? await db.select({ id: businesses.id, name: businesses.name, slug: businesses.slug }).from(businesses).where(eq(businesses.id, c.businessId)) : [];
    const info = SUPPORT_CATEGORY_INFO[c.category as SupportCategory];
    return {
      id: c.id, reference: c.reference, category: c.category, categoryLabel: info.label, subject: c.subject,
      status: c.status, statusLabel: SUPPORT_STATUS_LABELS[c.status as SupportStatus],
      responsibility: c.responsibility,
      responsibilityNote: c.responsibility === "business"
        ? `${biz?.name ?? "The business"} is responsible for resolving this. If they don't respond in time, or you disagree with their answer, you can escalate to VYBE.`
        : "VYBE support handles this case.",
      business: biz ?? null,
      link: c.linkType ? { type: c.linkType, id: c.linkId } : null,
      respondBy: c.respondBy, escalatedAt: c.escalatedAt, resolution: c.resolution, resolvedAt: c.resolvedAt, createdAt: c.createdAt, updatedAt: c.updatedAt,
      viewerSide: side,
      actions: allowedActions(c, side),
      events: events.map(({ e, name }) => ({
        id: e.id, side: e.actorSide, kind: e.kind, body: e.body, internal: e.internal, at: e.createdAt,
        // Business and staff names are shown; a customer's name is shown only to the business and staff.
        author: e.actorSide === "system" ? "VYBE" : e.actorSide === "staff" ? "VYBE support" : e.actorSide === "business" ? biz?.name ?? "Business" : side === "customer" ? "You" : name ?? "Customer",
        fromStatus: e.fromStatus, toStatus: e.toStatus,
        evidenceUrl: e.evidenceAssetId ? mediaUrl(e.evidenceAssetId) : null,
      })),
    };
  }

  async function addEvents(tx: Db, caseId: string, actor: { id: string | null; side: SupportSide | "system" }, kind: string, body: string | null, evidence: string[] = [], transition?: { from: string; to: string }, internal = false) {
    const side = actor.side === "customer" ? "user" : actor.side;
    await tx.insert(supportCaseEvents).values({ caseId, actorUserId: actor.id, actorSide: side, kind, body, internal, fromStatus: transition?.from ?? null, toStatus: transition?.to ?? null });
    for (const a of evidence) await tx.insert(supportCaseEvents).values({ caseId, actorUserId: actor.id, actorSide: side, kind: "evidence", evidenceAssetId: a, internal });
  }

  async function tell(c: SupportCase, to: "customer" | "business", title: string, body?: string, key = Date.now().toString()) {
    if (to === "customer") {
      await notify(db, [c.openedBy], { type: "message.support_update", title, body, link: `/support/${c.id}`, dedupeKey: `support:${c.id}:c:${key}` });
    } else if (c.businessId) {
      await notify(db, await responders(c.businessId), { type: "business.support_case", title, body, link: `/studio/${c.businessId}/support/${c.id}`, dedupeKey: `support:${c.id}:b:${key}` });
    }
  }

  // ───────────── Customers ─────────────

  app.post("/support/cases", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } }, schema: { tags: ["support"], body: openSupportCaseSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "support_center", req.user);
    const { category, subject, description, link, evidenceAssetIds } = req.body;
    const info = SUPPORT_CATEGORY_INFO[category];
    if (link && !info.links.includes(link.type)) throw invalid(`A ${info.label.toLowerCase()} case can't be linked to that.`, [{ path: "link", message: "Choose a matching item" }]);
    const needsLink = info.responsibility === "business";
    if (needsLink && !link) throw invalid("Choose what this is about, so we can send it to the right business.", [{ path: "link", message: "Required" }]);
    const target = link ? await resolveLink(user, link.type, link.id) : { businessId: null, label: "" };
    await checkEvidence(user, evidenceAssetIds);
    // Business cases go to that business; anything without a business (or the platform's own areas) goes to VYBE.
    const responsibility = info.responsibility === "business" && target.businessId ? "business" : "platform";
    const status: SupportStatus = responsibility === "business" ? "awaiting_business" : "open";
    const priority = category === "safety" ? 3 : category === "prize" || category === "account" ? 2 : 1;
    const created = await db.transaction(async (tx) => {
      let c: SupportCase | undefined;
      for (let i = 0; i < 5 && !c; i++) {
        [c] = await tx.insert(supportCases).values({
          reference: supportReference(), openedBy: user.id, category, subject, status, responsibility, businessId: target.businessId,
          linkType: link?.type ?? null, linkId: link?.id ?? null, priority, respondBy: new Date(Date.now() + info.respondHours * HOUR),
        }).onConflictDoNothing({ target: supportCases.reference }).returning();
      }
      if (!c) throw conflict("Couldn't create the case. Try again.");
      await addEvents(tx as unknown as Db, c.id, { id: user.id, side: "customer" }, "message", description, evidenceAssetIds, { from: "new", to: status });
      return c;
    });
    if (responsibility === "business") await tell(created, "business", `New support case ${created.reference}`, subject, "opened");
    await tell(created, "customer", `We received your case ${created.reference}`, responsibility === "business" ? "The business has been asked to respond." : "VYBE support will respond.", "opened");
    return reply.status(201).send({ case: await caseView(created, "customer") });
  });

  app.get("/support/cases", { schema: { tags: ["support"], querystring: z.object({ status: z.enum(["active", "resolved", "all"]).default("all") }) } }, async (req) => {
    const user = requireUser(req);
    await requireFlag(db, "support_center", req.user);
    const rows = await db.select({ c: supportCases, business: businesses.name }).from(supportCases).leftJoin(businesses, eq(businesses.id, supportCases.businessId))
      .where(and(eq(supportCases.openedBy, user.id),
        req.query.status === "active" ? inArray(supportCases.status, ["open", "awaiting_business", "awaiting_customer", "escalated"])
          : req.query.status === "resolved" ? inArray(supportCases.status, ["resolved", "closed"]) : undefined))
      .orderBy(desc(supportCases.updatedAt)).limit(100);
    return { data: rows.map(({ c, business }) => ({ ...summary(c), business })) };
  });

  function summary(c: SupportCase) {
    return {
      id: c.id, reference: c.reference, category: c.category, categoryLabel: SUPPORT_CATEGORY_INFO[c.category as SupportCategory].label, subject: c.subject,
      status: c.status, statusLabel: SUPPORT_STATUS_LABELS[c.status as SupportStatus], responsibility: c.responsibility, priority: c.priority,
      respondBy: c.respondBy, overdue: !!c.respondBy && c.respondBy < new Date() && !["resolved", "closed", "awaiting_customer"].includes(c.status),
      assignedTo: c.assignedTo, createdAt: c.createdAt, updatedAt: c.updatedAt,
    };
  }

  /** What the customer can link a new case to: their prizes, entries' competitions. (Products/ads/videos are linked from their pages.) */
  app.get("/support/linkable", { schema: { tags: ["support"] } }, async (req) => {
    const user = requireUser(req);
    const prizes = await db.select({ id: fulfillmentCases.id, status: fulfillmentCases.status, business: businesses.name, competition: competitions.title })
      .from(fulfillmentCases).innerJoin(businesses, eq(businesses.id, fulfillmentCases.businessId)).innerJoin(competitions, eq(competitions.id, fulfillmentCases.competitionId))
      .where(eq(fulfillmentCases.winnerUserId, user.id)).orderBy(desc(fulfillmentCases.createdAt)).limit(50);
    const comps = await db.selectDistinct({ id: competitions.id, title: competitions.title, business: businesses.name }).from(competitionEntries)
      .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId)).innerJoin(businesses, eq(businesses.id, competitions.businessId))
      .where(eq(competitionEntries.userId, user.id)).orderBy(competitions.title).limit(50);
    return {
      prizes: prizes.map((p) => ({ type: "fulfillment_case", id: p.id, label: `${p.competition} — ${p.business}` })),
      competitions: comps.map((c) => ({ type: "competition", id: c.id, label: `${c.title} — ${c.business}` })),
    };
  });

  app.get("/support/cases/:id", { schema: { tags: ["support"], params: idParam } }, async (req) => {
    const c = await loadCase(req.params.id);
    const side = await sideOf(req, c);
    return { case: await caseView(c, side) };
  });

  // ───────────── Actions (every party; the state machine decides) ─────────────

  async function act(req: AnyRequest, id: string, action: SupportAction, run: (c: SupportCase, side: SupportSide, user: SessionUser) => Promise<{ to: SupportStatus; body?: string | null; evidence?: string[]; patch?: Partial<typeof supportCases.$inferInsert>; notifyCustomer?: string; notifyBusiness?: string }>) {
    const user = requireUser(req);
    const c = await loadCase(id);
    const side = await sideOf(req, c);
    if (!allowedActions(c, side).includes(action)) throw conflict(`You can't ${action.replace("_", " ")} this case while it's "${SUPPORT_STATUS_LABELS[c.status as SupportStatus].toLowerCase()}".`);
    const r = await run(c, side, user);
    const updated = await db.transaction(async (tx) => {
      // Optimistic check: the case must still be in the status we validated against.
      const [u] = await tx.update(supportCases).set({ status: r.to, updatedAt: new Date(), ...r.patch }).where(and(eq(supportCases.id, c.id), eq(supportCases.status, c.status))).returning();
      if (!u) throw conflict("This case changed while you were working on it. Reload and try again.");
      await addEvents(tx as unknown as Db, c.id, { id: user.id, side }, action === "reply" || action === "request_info" ? "message" : action, r.body ?? null, r.evidence ?? [], c.status !== r.to ? { from: c.status, to: r.to } : undefined);
      return u;
    });
    if (side === "staff") await audit(db, req, { action: `support.${action}`, targetType: "support_case", targetId: c.id, businessId: c.businessId ?? undefined, metadata: { reference: c.reference, from: c.status, to: r.to } });
    const key = `${action}:${Date.now()}`;
    if (r.notifyCustomer && side !== "customer") await tell(updated, "customer", r.notifyCustomer, `Case ${c.reference}`, key);
    if (r.notifyBusiness && side !== "business" && c.responsibility === "business") await tell(updated, "business", r.notifyBusiness, `Case ${c.reference}`, key);
    return { case: await caseView(updated, side) };
  }

  app.post("/support/cases/:id/reply", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["support"], params: idParam, body: supportReplySchema } }, async (req) =>
    act(req, req.params.id, "reply", async (c, side, user) => {
      await checkEvidence(user, req.body.evidenceAssetIds);
      return {
        to: statusAfterReply(c.status as SupportStatus, side, c.responsibility as "business" | "platform"), body: req.body.body, evidence: req.body.evidenceAssetIds,
        notifyCustomer: side === "business" ? "The business replied to your case" : "VYBE support replied to your case",
        notifyBusiness: "The customer replied to a support case",
      };
    }));

  app.post("/support/cases/:id/escalate", { schema: { tags: ["support"], params: idParam, body: supportActionSchema } }, async (req) =>
    act(req, req.params.id, "escalate", async () => ({
      to: "escalated", body: req.body.note ?? null, patch: { escalatedAt: new Date(), respondBy: new Date(Date.now() + 72 * HOUR) },
      notifyCustomer: "Your case was escalated to VYBE support", notifyBusiness: "A support case was escalated to VYBE",
    })));

  app.post("/support/cases/:id/resolve", { schema: { tags: ["support"], params: idParam, body: supportResolveSchema } }, async (req) =>
    act(req, req.params.id, "resolve", async () => ({
      to: "resolved", body: req.body.resolution, patch: { resolution: req.body.resolution, resolvedAt: new Date() },
      notifyCustomer: "Your case was resolved", notifyBusiness: "VYBE resolved a support case",
    })));

  app.post("/support/cases/:id/reopen", { schema: { tags: ["support"], params: idParam, body: supportReplySchema } }, async (req) =>
    act(req, req.params.id, "reopen", async (c) => ({
      to: c.escalatedAt ? "escalated" : c.responsibility === "business" ? "awaiting_business" : "open", body: req.body.body,
      patch: { resolvedAt: null, resolution: null, respondBy: new Date(Date.now() + 72 * HOUR) },
      notifyBusiness: "A customer reopened a support case",
    })));

  app.post("/support/cases/:id/close", { schema: { tags: ["support"], params: idParam, body: supportActionSchema } }, async (req) =>
    act(req, req.params.id, "close", async () => ({ to: "closed", body: req.body.note ?? null, notifyBusiness: "A support case was closed" })));

  // ───────────── Businesses ─────────────

  app.get("/businesses/:id/support-cases", { schema: { tags: ["support"], params: idParam, querystring: z.object({ status: z.enum(["active", "resolved", "all"]).default("active") }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    if (!answers(access.permissions as Set<string>)) throw notFound("Page");
    await requireFlag(db, "support_center", req.user);
    const rows = await db.select().from(supportCases).where(and(
      eq(supportCases.businessId, access.businessId), eq(supportCases.responsibility, "business"),
      req.query.status === "active" ? inArray(supportCases.status, ["open", "awaiting_business", "awaiting_customer", "escalated"])
        : req.query.status === "resolved" ? inArray(supportCases.status, ["resolved", "closed"]) : undefined,
    )).orderBy(desc(supportCases.priority), asc(supportCases.respondBy)).limit(200);
    return { data: rows.map(summary) };
  });

  // ───────────── VYBE staff ─────────────

  app.get("/admin/support", { schema: { tags: ["support"], querystring: z.object({ view: z.enum(["queue", "escalated", "overdue", "mine", "resolved"]).default("queue") }) } }, async (req) => {
    const staff = requireStaff(req);
    const v = req.query.view;
    const active = inArray(supportCases.status, ["open", "awaiting_business", "awaiting_customer", "escalated"]);
    const where =
      v === "queue" ? and(or(eq(supportCases.status, "open"), eq(supportCases.status, "escalated")))
        : v === "escalated" ? eq(supportCases.status, "escalated")
          : v === "overdue" ? and(inArray(supportCases.status, ["open", "awaiting_business", "escalated"]), lte(supportCases.respondBy, new Date()))
            : v === "mine" ? and(active, eq(supportCases.assignedTo, staff.id))
              : inArray(supportCases.status, ["resolved", "closed"]);
    const rows = await db.select({ c: supportCases, business: businesses.name, opener: userProfiles.handle }).from(supportCases)
      .leftJoin(businesses, eq(businesses.id, supportCases.businessId)).innerJoin(userProfiles, eq(userProfiles.userId, supportCases.openedBy))
      .where(where).orderBy(desc(supportCases.priority), asc(supportCases.respondBy)).limit(200);
    const [counts] = await db.select({
      queue: sql<number>`count(*) filter (where ${supportCases.status} in ('open','escalated'))::int`,
      escalated: sql<number>`count(*) filter (where ${supportCases.status} = 'escalated')::int`,
      overdue: sql<number>`count(*) filter (where ${supportCases.status} in ('open','awaiting_business','escalated') and ${supportCases.respondBy} <= now())::int`,
      unassigned: sql<number>`count(*) filter (where ${supportCases.status} in ('open','escalated') and ${supportCases.assignedTo} is null)::int`,
    }).from(supportCases);
    return { data: rows.map(({ c, business, opener }) => ({ ...summary(c), business, opener })), counts };
  });

  app.post("/admin/support/:id/assign", { schema: { tags: ["support"], params: idParam, body: z.object({ toMe: z.boolean() }) } }, async (req) => {
    const staff = requireStaff(req);
    const c = await loadCase(req.params.id);
    await db.update(supportCases).set({ assignedTo: req.body.toMe ? staff.id : null }).where(eq(supportCases.id, c.id));
    await audit(db, req, { action: req.body.toMe ? "support.assigned" : "support.unassigned", targetType: "support_case", targetId: c.id, metadata: { reference: c.reference } });
    return { case: await caseView({ ...c, assignedTo: req.body.toMe ? staff.id : null }, "staff") };
  });

  app.post("/admin/support/:id/note", { schema: { tags: ["support"], params: idParam, body: z.object({ body: z.string().trim().min(1).max(5000) }) } }, async (req, reply) => {
    const staff = requireStaff(req);
    const c = await loadCase(req.params.id);
    await addEvents(db, c.id, { id: staff.id, side: "staff" }, "internal_note", req.body.body, [], undefined, true);
    await audit(db, req, { action: "support.internal_note", targetType: "support_case", targetId: c.id, metadata: { reference: c.reference } });
    return reply.status(201).send({ case: await caseView(c, "staff") });
  });

};
