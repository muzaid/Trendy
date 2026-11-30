/**
 * X3 creator economy: creator profiles, sponsorship briefs and applications, collaborations with deliverables.
 * Fees are recorded in the creator earnings ledger when work is approved. No money moves on VYBE until a payout
 * provider is connected; the UI says so wherever an amount appears.
 */
import {
  businessMembers, businesses, collaborationDeliverables, collaborations, creatorApplications, creatorProfiles, sponsorshipBriefs, userProfiles, users,
  videoMetricsDaily, videos, type Collaboration, type Db,
} from "@vybe/db";
import {
  acceptApplicationSchema, ageOn, applicationSchema, briefSchema, canCollab, collabCancelSchema, collabInviteSchema, COLLAB_STATUS_LABELS, creatorProfileSchema,
  deliverableReviewSchema, deliverableSubmitSchema, DISCLOSURE_RULE, getCity, supportReference, type CollabAction, type CollabStatus,
} from "@vybe/domain";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { post } from "../lib/ledger";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest, type SessionUser } from "../lib/session";
import type { ModulePlugin } from "./types";
import { hydrate, publicEligibility, videoSelect } from "./videos/query";

const idParam = z.object({ id: z.string().uuid() });
type Q = Pick<Db, "select">;

async function creatorStats(db: Q, userId: string) {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const [s] = await db.select({ views: sql<number>`coalesce(sum(${videoMetricsDaily.views}),0)::int`, likes: sql<number>`coalesce(sum(${videoMetricsDaily.likes}),0)::int` })
    .from(videoMetricsDaily).innerJoin(videos, eq(videos.id, videoMetricsDaily.videoId)).where(and(eq(videos.ownerUserId, userId), gte(videoMetricsDaily.day, since)));
  const [v] = await db.select({ n: sql<number>`count(*)::int` }).from(videos).where(and(eq(videos.ownerUserId, userId), eq(videos.status, "published")));
  return { views90d: s?.views ?? 0, likes90d: s?.likes ?? 0, videos: v?.n ?? 0 };
}

export const creatorRoutes: ModulePlugin = async (app, { db }) => {
  const flag = (req: AnyRequest) => requireFlag(db, "creators", req.user ?? null);

  async function profileView(userId: string, viewer: SessionUser | null) {
    const [row] = await db.select({ c: creatorProfiles, p: userProfiles }).from(creatorProfiles).innerJoin(userProfiles, eq(userProfiles.userId, creatorProfiles.userId)).where(eq(creatorProfiles.userId, userId));
    if (!row) return null;
    const portfolio = row.c.portfolioVideoIds.length ? await videoSelect(db).where(and(inArray(videos.id, row.c.portfolioVideoIds), publicEligibility(viewer, viewer?.country ?? null))) : [];
    return {
      handle: row.p.handle, displayName: row.p.displayName, avatarUrl: row.p.avatarUrl, bio: row.p.bio,
      headline: row.c.headline, categories: row.c.categories, city: getCity(row.c.city), country: row.c.country, availability: row.c.availability, ratesNote: row.c.ratesNote,
      status: row.c.status, portfolio: await hydrate(db, viewer, portfolio),
      // Audience numbers only if the creator chose to share them.
      stats: row.c.shareAudienceMetrics ? await creatorStats(db, userId) : null,
    };
  }

  // ───────────── Creator profiles ─────────────

  app.get("/me/creator", { schema: { tags: ["creators"] } }, async (req) => {
    const user = requireUser(req);
    const [c] = await db.select().from(creatorProfiles).where(eq(creatorProfiles.userId, user.id));
    return { profile: c ?? null, stats: await creatorStats(db, user.id) };
  });

  app.put("/me/creator", { schema: { tags: ["creators"], body: creatorProfileSchema } }, async (req) => {
    const user = requireUser(req);
    await flag(req);
    if (ageOn(new Date(user.birthDate)) < 18) throw forbidden("Creator profiles are for adults (18+).");
    const v = req.body;
    if (v.city && getCity(v.city)?.country !== user.country) throw invalid("Choose a city in your country.", [{ path: "city", message: "Unknown city" }]);
    if (v.portfolioVideoIds.length) {
      const own = await db.select({ id: videos.id }).from(videos).where(and(inArray(videos.id, v.portfolioVideoIds), eq(videos.ownerUserId, user.id), eq(videos.status, "published"), eq(videos.visibility, "public")));
      if (own.length !== new Set(v.portfolioVideoIds).size) throw invalid("Portfolio videos must be your own public videos.", [{ path: "portfolioVideoIds", message: "Choose your public videos" }]);
    }
    const values = { ...v, country: user.country };
    await db.insert(creatorProfiles).values({ userId: user.id, ...values }).onConflictDoUpdate({ target: creatorProfiles.userId, set: values });
    return { profile: await profileView(user.id, req.user) };
  });

  app.get("/creators", { schema: { tags: ["creators"], querystring: z.object({ category: z.string().max(40).optional(), city: z.string().max(40).optional(), q: z.string().trim().max(60).optional() }) } }, async (req) => {
    await flag(req);
    const { category, city, q } = req.query;
    const rows = await db.select({ c: creatorProfiles, p: userProfiles }).from(creatorProfiles).innerJoin(userProfiles, eq(userProfiles.userId, creatorProfiles.userId)).innerJoin(users, eq(users.id, creatorProfiles.userId))
      .where(and(eq(creatorProfiles.status, "active"), eq(users.status, "active"), category ? sql`${category} = any(${creatorProfiles.categories})` : undefined, city ? eq(creatorProfiles.city, city) : undefined,
        q ? sql`(${userProfiles.handle} ilike ${`%${q}%`} or ${userProfiles.displayName} ilike ${`%${q}%`} or ${creatorProfiles.headline} ilike ${`%${q}%`})` : undefined))
      .orderBy(desc(creatorProfiles.updatedAt)).limit(60);
    return {
      data: await Promise.all(rows.map(async ({ c, p }) => ({
        handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl, headline: c.headline, categories: c.categories, city: getCity(c.city)?.name ?? null,
        availability: c.availability, stats: c.shareAudienceMetrics ? await creatorStats(db, c.userId) : null,
      }))),
    };
  });

  app.get("/creators/:handle", { schema: { tags: ["creators"], params: z.object({ handle: z.string().min(1).max(40) }) } }, async (req) => {
    await flag(req);
    const [p] = await db.select().from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${req.params.handle.toLowerCase()}`);
    const view = p ? await profileView(p.userId, req.user ?? null) : null;
    if (!view || view.status !== "active") throw notFound("Creator");
    return { creator: view };
  });

  async function requireCreator(user: SessionUser) {
    const [c] = await db.select().from(creatorProfiles).where(eq(creatorProfiles.userId, user.id));
    if (!c || c.status !== "active") throw forbidden("Set up your creator profile first.");
    return c;
  }
  async function isTeamMember(userId: string, businessId: string) {
    const [m] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, userId), eq(businessMembers.status, "active")));
    return !!m;
  }

  // ───────────── Sponsorship briefs ─────────────

  app.post("/businesses/:id/briefs", { schema: { tags: ["creators"], params: idParam, body: briefSchema } }, async (req, reply) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await flag(req);
    if (a.business.status !== "active") throw conflict("Restricted businesses can't publish briefs.");
    const v = req.body;
    if (new Date(v.applyBy) <= new Date()) throw invalid("Choose a date in the future.", [{ path: "applyBy", message: "Must be in the future" }]);
    const [b] = await db.insert(sponsorshipBriefs).values({ ...v, applyBy: new Date(v.applyBy), businessId: a.businessId, createdBy: req.user!.id }).returning();
    await audit(db, req, { action: "creators.brief_published", targetType: "brief", targetId: b!.id, businessId: a.businessId });
    return reply.status(201).send({ brief: b });
  });

  app.patch("/briefs/:id", { schema: { tags: ["creators"], params: idParam, body: z.object({ status: z.enum(["open", "closed"]) }) } }, async (req) => {
    const [b] = await db.select().from(sponsorshipBriefs).where(eq(sponsorshipBriefs.id, req.params.id));
    if (!b) throw notFound("Brief");
    await requireBusinessAccess(db, req, b.businessId, "campaigns.manage");
    const [u] = await db.update(sponsorshipBriefs).set({ status: req.body.status }).where(eq(sponsorshipBriefs.id, b.id)).returning();
    return { brief: u };
  });

  app.get("/businesses/:id/briefs", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    const rows = await db.select({ b: sponsorshipBriefs, apps: sql<number>`(select count(*)::int from ${creatorApplications} x where x.brief_id = "sponsorship_briefs"."id" and x.status <> 'withdrawn')` })
      .from(sponsorshipBriefs).where(eq(sponsorshipBriefs.businessId, a.businessId)).orderBy(desc(sponsorshipBriefs.createdAt));
    return { data: rows.map(({ b, apps }) => ({ ...b, applications: apps })) };
  });

  app.get("/briefs", { schema: { tags: ["creators"], querystring: z.object({ category: z.string().max(40).optional() }) } }, async (req) => {
    await flag(req);
    const rows = await db.select({ b: sponsorshipBriefs, name: businesses.name, slug: businesses.slug, logoUrl: businesses.logoUrl, verified: businesses.verificationStatus }).from(sponsorshipBriefs)
      .innerJoin(businesses, eq(businesses.id, sponsorshipBriefs.businessId))
      .where(and(eq(sponsorshipBriefs.status, "open"), gte(sponsorshipBriefs.applyBy, new Date()), eq(businesses.status, "active"),
        req.query.category ? sql`${req.query.category} = any(${sponsorshipBriefs.categories})` : undefined,
        req.user ? sql`(cardinality(${sponsorshipBriefs.countries}) = 0 or ${req.user.country} = any(${sponsorshipBriefs.countries}))` : undefined))
      .orderBy(asc(sponsorshipBriefs.applyBy)).limit(60);
    const mine = req.user ? new Map((await db.select().from(creatorApplications).where(eq(creatorApplications.creatorId, req.user.id))).map((x) => [x.briefId, x.status])) : new Map();
    return { data: rows.map(({ b, ...biz }) => ({ ...b, business: { ...biz, verified: biz.verified === "verified" }, myApplication: mine.get(b.id) ?? null })) };
  });

  app.post("/briefs/:id/apply", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } }, schema: { tags: ["creators"], params: idParam, body: applicationSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await flag(req);
    await requireCreator(user);
    const [b] = await db.select().from(sponsorshipBriefs).where(eq(sponsorshipBriefs.id, req.params.id));
    if (!b || b.status !== "open" || b.applyBy < new Date()) throw notFound("Brief");
    if (await isTeamMember(user.id, b.businessId)) throw forbidden("You can't apply to your own business's brief.");
    if (b.countries.length && !b.countries.includes(user.country)) throw forbidden("This brief is for creators in other countries.");
    const [x] = await db.insert(creatorApplications).values({ briefId: b.id, creatorId: user.id, ...req.body }).onConflictDoNothing().returning();
    if (!x) throw conflict("You've already applied.");
    const owners = (await db.select({ u: businessMembers.userId, role: businessMembers.role }).from(businessMembers).where(and(eq(businessMembers.businessId, b.businessId), eq(businessMembers.status, "active"))))
      .filter((m) => ["owner", "admin", "manager"].includes(m.role)).map((m) => m.u);
    await notify(db, owners, { type: "business.creator_application", title: `New application: ${b.title}`, link: `/studio/${b.businessId}/creators?brief=${b.id}`, dedupeKey: `application:${x.id}` });
    return reply.status(201).send({ application: x });
  });

  app.get("/me/applications", { schema: { tags: ["creators"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ x: creatorApplications, title: sponsorshipBriefs.title, currency: sponsorshipBriefs.currency, business: businesses.name }).from(creatorApplications)
      .innerJoin(sponsorshipBriefs, eq(sponsorshipBriefs.id, creatorApplications.briefId)).innerJoin(businesses, eq(businesses.id, sponsorshipBriefs.businessId))
      .where(eq(creatorApplications.creatorId, user.id)).orderBy(desc(creatorApplications.createdAt));
    return { data: rows.map(({ x, ...r }) => ({ ...x, ...r })) };
  });

  app.post("/applications/:id/withdraw", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [u] = await db.update(creatorApplications).set({ status: "withdrawn" })
      .where(and(eq(creatorApplications.id, req.params.id), eq(creatorApplications.creatorId, user.id), inArray(creatorApplications.status, ["submitted", "shortlisted"]))).returning();
    if (!u) throw conflict("This application can't be withdrawn.");
    return { application: u };
  });

  app.get("/briefs/:id/applications", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const [b] = await db.select().from(sponsorshipBriefs).where(eq(sponsorshipBriefs.id, req.params.id));
    if (!b) throw notFound("Brief");
    await requireBusinessAccess(db, req, b.businessId, "campaigns.manage");
    const rows = await db.select({ x: creatorApplications, p: userProfiles }).from(creatorApplications).innerJoin(userProfiles, eq(userProfiles.userId, creatorApplications.creatorId))
      .where(and(eq(creatorApplications.briefId, b.id), sql`${creatorApplications.status} <> 'withdrawn'`)).orderBy(desc(creatorApplications.createdAt));
    return {
      brief: b,
      data: await Promise.all(rows.map(async ({ x, p }) => {
        const [c] = await db.select().from(creatorProfiles).where(eq(creatorProfiles.userId, x.creatorId));
        return { ...x, creator: { handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl, headline: c?.headline ?? null, stats: c?.shareAudienceMetrics ? await creatorStats(db, x.creatorId) : null } };
      })),
    };
  });

  async function loadApplication(req: AnyRequest, id: string) {
    const [row] = await db.select({ x: creatorApplications, b: sponsorshipBriefs }).from(creatorApplications).innerJoin(sponsorshipBriefs, eq(sponsorshipBriefs.id, creatorApplications.briefId)).where(eq(creatorApplications.id, id));
    if (!row) throw notFound("Application");
    await requireBusinessAccess(db, req, row.b.businessId, "campaigns.manage");
    return row;
  }

  for (const status of ["shortlisted", "declined"] as const) {
    app.post(`/applications/:id/${status === "shortlisted" ? "shortlist" : "decline"}`, { schema: { tags: ["creators"], params: idParam } }, async (req) => {
      const { x, b } = await loadApplication(req, req.params.id);
      const [u] = await db.update(creatorApplications).set({ status }).where(and(eq(creatorApplications.id, x.id), inArray(creatorApplications.status, ["submitted", "shortlisted"]))).returning();
      if (!u) throw conflict("This application was already decided.");
      if (status === "declined") await notify(db, [x.creatorId], { type: "message.creator_application", title: `Not selected: ${b.title}`, link: "/me/creator", dedupeKey: `application:${x.id}:declined` });
      return { application: u };
    });
  }

  // ───────────── Collaborations ─────────────

  async function createCollab(tx: Db, v: { businessId: string; creatorId: string; title: string; brief: string; currency: string; feeMinor: number; usageRights: string; dueAt: Date; deliverables: string[]; briefId?: string; applicationId?: string; createdBy: string }) {
    const [c] = await tx.insert(collaborations).values({
      reference: supportReference().replace("VB-", "CO-"), businessId: v.businessId, creatorId: v.creatorId, title: v.title, brief: v.brief, currency: v.currency,
      feeMinor: v.feeMinor, usageRights: v.usageRights, dueAt: v.dueAt, status: "invited", briefId: v.briefId ?? null, applicationId: v.applicationId ?? null, createdBy: v.createdBy,
    }).returning();
    await tx.insert(collaborationDeliverables).values(v.deliverables.map((d, i) => ({ collaborationId: c!.id, description: d, position: i })));
    await notify(tx, [v.creatorId], { type: "message.collaboration", title: `Collaboration offer: ${v.title}`, body: "Review the fee, deliverables and usage rights, then accept or decline.", link: `/me/collaborations/${c!.id}`, dedupeKey: `collab:${c!.id}:invited` });
    return c!;
  }

  app.post("/applications/:id/accept", { schema: { tags: ["creators"], params: idParam, body: acceptApplicationSchema } }, async (req, reply) => {
    const { x, b } = await loadApplication(req, req.params.id);
    if (!["submitted", "shortlisted"].includes(x.status)) throw conflict("This application was already decided.");
    const c = await db.transaction(async (tx) => {
      const [u] = await tx.update(creatorApplications).set({ status: "accepted" }).where(and(eq(creatorApplications.id, x.id), inArray(creatorApplications.status, ["submitted", "shortlisted"]))).returning();
      if (!u) throw conflict("This application was already decided.");
      return createCollab(tx as unknown as Db, { businessId: b.businessId, creatorId: x.creatorId, title: b.title, brief: b.description, currency: b.currency, feeMinor: req.body.feeMinor, usageRights: b.usageRights, dueAt: new Date(req.body.dueAt), deliverables: req.body.deliverables, briefId: b.id, applicationId: x.id, createdBy: req.user!.id });
    });
    await audit(db, req, { action: "creators.collaboration_offered", targetType: "collaboration", targetId: c.id, businessId: b.businessId, metadata: { feeMinor: c.feeMinor, currency: c.currency } });
    return reply.status(201).send({ collaboration: c });
  });

  app.post("/businesses/:id/collaborations", { schema: { tags: ["creators"], params: idParam, body: collabInviteSchema } }, async (req, reply) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    await flag(req);
    const v = req.body;
    const [p] = await db.select().from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${v.creatorHandle.replace(/^@/, "").toLowerCase()}`);
    const [cp] = p ? await db.select().from(creatorProfiles).where(and(eq(creatorProfiles.userId, p.userId), eq(creatorProfiles.status, "active"))) : [];
    if (!p || !cp) throw invalid("That person doesn't have an active creator profile.", [{ path: "creatorHandle", message: "Not a creator" }]);
    if (await isTeamMember(p.userId, a.businessId)) throw invalid("You can't hire someone on your own team as a creator.", [{ path: "creatorHandle", message: "Team member" }]);
    if (new Date(v.dueAt) <= new Date()) throw invalid("Choose a due date in the future.", [{ path: "dueAt", message: "Must be in the future" }]);
    const c = await db.transaction((tx) => createCollab(tx as unknown as Db, { ...v, businessId: a.businessId, creatorId: p.userId, dueAt: new Date(v.dueAt), createdBy: req.user!.id }));
    await audit(db, req, { action: "creators.collaboration_offered", targetType: "collaboration", targetId: c.id, businessId: a.businessId, metadata: { feeMinor: c.feeMinor, currency: c.currency } });
    return reply.status(201).send({ collaboration: c });
  });

  async function collabSide(req: AnyRequest, c: Collaboration): Promise<"creator" | "business"> {
    const user = requireUser(req);
    if (c.creatorId === user.id) return "creator";
    const a = await requireBusinessAccess(db, req, c.businessId).catch(() => null);
    if (a && (a.permissions.has("campaigns.manage") || a.permissions.has("content.manage"))) return "business";
    throw notFound("Collaboration");
  }
  async function collabView(c: Collaboration, side: "creator" | "business") {
    const [biz] = await db.select({ id: businesses.id, name: businesses.name, slug: businesses.slug }).from(businesses).where(eq(businesses.id, c.businessId));
    const [cr] = await db.select({ handle: userProfiles.handle, displayName: userProfiles.displayName }).from(userProfiles).where(eq(userProfiles.userId, c.creatorId));
    const ds = await db.select().from(collaborationDeliverables).where(eq(collaborationDeliverables.collaborationId, c.id)).orderBy(asc(collaborationDeliverables.position));
    const actions = (["accept", "decline", "submit", "review", "cancel"] as CollabAction[]).filter((a) => canCollab(a, c.status as CollabStatus, side));
    return {
      ...c, statusLabel: COLLAB_STATUS_LABELS[c.status as CollabStatus], business: biz, creator: cr, side, actions, disclosureRule: DISCLOSURE_RULE,
      paymentNote: "VYBE records this fee for both of you. It isn't paid through VYBE yet — the business pays you directly under this agreement.",
      deliverables: ds.map((d) => ({ ...d, videoUrl: d.videoId ? `/v/${d.videoId}` : null })),
    };
  }
  async function loadCollab(id: string) {
    const [c] = await db.select().from(collaborations).where(eq(collaborations.id, id));
    if (!c) throw notFound("Collaboration");
    return c;
  }

  app.get("/collaborations/:id", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const c = await loadCollab(req.params.id);
    return { collaboration: await collabView(c, await collabSide(req, c)) };
  });
  app.get("/me/collaborations", { schema: { tags: ["creators"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select().from(collaborations).where(eq(collaborations.creatorId, user.id)).orderBy(desc(collaborations.updatedAt));
    return { data: await Promise.all(rows.map((c) => collabView(c, "creator"))) };
  });
  app.get("/businesses/:id/collaborations", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const a = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    const rows = await db.select().from(collaborations).where(eq(collaborations.businessId, a.businessId)).orderBy(desc(collaborations.updatedAt));
    return { data: await Promise.all(rows.map((c) => collabView(c, "business"))) };
  });

  async function guard(req: AnyRequest, id: string, action: CollabAction) {
    const c = await loadCollab(id);
    const side = await collabSide(req, c);
    if (!canCollab(action, c.status as CollabStatus, side)) throw conflict(`You can't ${action} this collaboration while it's "${COLLAB_STATUS_LABELS[c.status as CollabStatus].toLowerCase()}".`);
    return { c, side };
  }
  const notifyOther = async (c: Collaboration, side: "creator" | "business", title: string) => {
    if (side === "business") return notify(db, [c.creatorId], { type: "message.collaboration", title, link: `/me/collaborations/${c.id}`, dedupeKey: `collab:${c.id}:${title}:${Date.now()}` });
    const team = (await db.select({ u: businessMembers.userId, role: businessMembers.role }).from(businessMembers).where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.status, "active")))).filter((m) => ["owner", "admin", "manager"].includes(m.role)).map((m) => m.u);
    return notify(db, team, { type: "business.collaboration", title, link: `/studio/${c.businessId}/creators?collab=${c.id}`, dedupeKey: `collab:${c.id}:${title}:${Date.now()}` });
  };

  app.post("/collaborations/:id/accept", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const { c, side } = await guard(req, req.params.id, "accept");
    const [u] = await db.update(collaborations).set({ status: "active", termsAcceptedAt: new Date() }).where(and(eq(collaborations.id, c.id), eq(collaborations.status, "invited"))).returning();
    if (!u) throw conflict("This collaboration changed. Reload and try again.");
    await notifyOther(u, side, `Accepted: ${c.title}`);
    return { collaboration: await collabView(u, side) };
  });
  app.post("/collaborations/:id/decline", { schema: { tags: ["creators"], params: idParam } }, async (req) => {
    const { c, side } = await guard(req, req.params.id, "decline");
    const [u] = await db.update(collaborations).set({ status: "declined" }).where(and(eq(collaborations.id, c.id), eq(collaborations.status, "invited"))).returning();
    await notifyOther(u!, side, `Declined: ${c.title}`);
    return { collaboration: await collabView(u!, side) };
  });
  app.post("/collaborations/:id/cancel", { schema: { tags: ["creators"], params: idParam, body: collabCancelSchema } }, async (req) => {
    const { c, side } = await guard(req, req.params.id, "cancel");
    const [u] = await db.update(collaborations).set({ status: "cancelled", cancelledBy: side, cancelReason: req.body.reason }).where(and(eq(collaborations.id, c.id), inArray(collaborations.status, ["invited", "active"]))).returning();
    if (side === "business") await audit(db, req, { action: "creators.collaboration_cancelled", targetType: "collaboration", targetId: c.id, businessId: c.businessId, metadata: { reason: req.body.reason } });
    await notifyOther(u!, side, `Cancelled: ${c.title}`);
    return { collaboration: await collabView(u!, side) };
  });

  const dParam = idParam.extend({ deliverableId: z.string().uuid() });
  app.post("/collaborations/:id/deliverables/:deliverableId/submit", { schema: { tags: ["creators"], params: dParam, body: deliverableSubmitSchema } }, async (req) => {
    const { c, side } = await guard(req, req.params.id, "submit");
    const [d] = await db.select().from(collaborationDeliverables).where(and(eq(collaborationDeliverables.id, req.params.deliverableId), eq(collaborationDeliverables.collaborationId, c.id)));
    if (!d || !["pending", "changes_requested"].includes(d.status)) throw conflict("This deliverable isn't waiting for a submission.");
    const [v] = await db.select().from(videos).where(eq(videos.id, req.body.videoId));
    if (!v || v.ownerUserId !== c.creatorId || v.status !== "published") throw invalid("Choose one of your published videos.", [{ path: "videoId", message: "Not your video" }]);
    if (!v.isSponsored) throw conflict(DISCLOSURE_RULE + " Edit the video and turn on “Paid partnership”, then submit again.");
    await db.update(collaborationDeliverables).set({ status: "submitted", videoId: v.id, submittedAt: new Date(), feedback: null }).where(eq(collaborationDeliverables.id, d.id));
    await db.update(collaborations).set({ updatedAt: new Date() }).where(eq(collaborations.id, c.id));
    await notifyOther(c, side, `Work submitted: ${c.title}`);
    return { collaboration: await collabView((await loadCollab(c.id)), side) };
  });

  app.post("/collaborations/:id/deliverables/:deliverableId/review", { schema: { tags: ["creators"], params: dParam, body: deliverableReviewSchema } }, async (req) => {
    const { c, side } = await guard(req, req.params.id, "review");
    const [d] = await db.select().from(collaborationDeliverables).where(and(eq(collaborationDeliverables.id, req.params.deliverableId), eq(collaborationDeliverables.collaborationId, c.id)));
    if (!d || d.status !== "submitted") throw conflict("This deliverable isn't waiting for review.");
    const approve = req.body.decision === "approve";
    const done = await db.transaction(async (tx) => {
      await tx.update(collaborationDeliverables).set(approve ? { status: "approved", approvedAt: new Date() } : { status: "changes_requested", feedback: req.body.feedback }).where(eq(collaborationDeliverables.id, d.id));
      if (!approve) return false;
      const rest = await tx.select({ s: collaborationDeliverables.status }).from(collaborationDeliverables).where(eq(collaborationDeliverables.collaborationId, c.id));
      if (rest.some((r) => r.s !== "approved")) return false;
      const [u] = await tx.update(collaborations).set({ status: "completed", completedAt: new Date() }).where(and(eq(collaborations.id, c.id), eq(collaborations.status, "active"))).returning();
      if (!u) return false;
      // Record what the business owes the creator (idempotent per collaboration). Not paid through VYBE.
      if (c.feeMinor > 0) await post(tx as unknown as Db, {
        ledger: "creator_earnings", accountType: "user", accountId: c.creatorId, scopeId: c.businessId, unit: c.currency, amount: c.feeMinor, bucket: "available",
        kind: "campaign_fee", referenceType: "collaboration", referenceId: c.id, memo: c.title, idempotencyKey: `collab:${c.id}:fee`, createdBy: req.user!.id,
      });
      return true;
    });
    await audit(db, req, { action: approve ? "creators.deliverable_approved" : "creators.changes_requested", targetType: "collaboration", targetId: c.id, businessId: c.businessId });
    await notifyOther(c, side, done ? `Completed: ${c.title}` : approve ? `Approved: ${d.description.slice(0, 60)}` : `Changes requested: ${c.title}`);
    return { collaboration: await collabView(await loadCollab(c.id), side) };
  });
};
