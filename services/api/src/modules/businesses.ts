import { auditLogs, businessBlocks, businessFulfillmentMetrics, businessFollows, businessSubscriptions, conversations, businessMembers, businesses, categories, userProfiles, users, videos } from "@vybe/db";
import {
  canAssignRole, canRemoveMember, createBusinessSchema, DomainError, effectivePermissions, ErrorCode,
  evaluateAccountAgeGate, inviteMemberSchema, reliability, RESERVED_SLUGS, slugify, updateBusinessSchema, updateMemberSchema,
  type PermissionOverrides, COUNTRY_TIME_ZONES, getCity,
} from "@vybe/domain";
import { and, desc, eq, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireBusinessAccess, requireUser } from "../lib/session";
import { requireStepUp } from "../lib/guards";
import type { ModulePlugin } from "./types";
import { publicVerifications } from "./verification";

const MAX_OWNED_BUSINESSES = 5;
const businessIdParam = z.object({ id: z.string().uuid() });
const memberParams = z.object({ id: z.string().uuid(), memberId: z.string().uuid() });
const slugParam = z.object({ slug: z.string().min(1).max(64) });
const auditQuery = z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });

export const businessRoutes: ModulePlugin = async (app, { db }) => {
  async function categoryBySlug(slug: string) {
    const [c] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
    if (!c) throw invalid("Choose a valid category", [{ path: "categorySlug", message: "Unknown category" }]);
    return c;
  }

  async function slugAvailable(slug: string) {
    if (RESERVED_SLUGS.has(slug)) return false;
    const [hit] = await db.select({ id: businesses.id }).from(businesses).where(sql`lower(${businesses.slug}) = ${slug}`).limit(1);
    return !hit;
  }

  // ── Create (business onboarding) ──
  app.post("/businesses", { schema: { tags: ["businesses"], body: createBusinessSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const input = req.body;
    if (user.status !== "active") throw forbidden("Your account is restricted from creating businesses");
    if (user.accountType !== "business") throw forbidden("Switch to a business account to create a business. Business accounts run competitions; personal accounts enter them.");
    const gate = evaluateAccountAgeGate(new Date(user.birthDate), user.country);
    if (!gate.allowed || !gate.competitionEligible) {
      throw new DomainError(ErrorCode.AGE_RESTRICTED, "You must be an adult in your country to register a business.");
    }
    const [{ owned } = { owned: 0 }] = await db
      .select({ owned: sql<number>`count(*)::int` })
      .from(businesses)
      .where(and(eq(businesses.ownerUserId, user.id), ne(businesses.status, "closed")));
    if (owned >= MAX_OWNED_BUSINESSES) throw conflict(`You can own up to ${MAX_OWNED_BUSINESSES} businesses.`);

    const category = await categoryBySlug(input.categorySlug);

    let slug = input.slug ?? slugify(input.name);
    if (slug.length < 3) slug = `${slug}-biz`.replace(/^-/, "");
    if (input.slug) {
      if (!(await slugAvailable(slug))) throw conflict("That profile link is taken", [{ path: "slug", message: "Already taken" }]);
    } else {
      const base = slug;
      for (let i = 2; !(await slugAvailable(slug)); i++) slug = `${base}-${i}`;
    }

    const created = await db.transaction(async (tx) => {
      const [b] = await tx
        .insert(businesses)
        .values({
          ownerUserId: user.id, name: input.name, slug, tagline: input.tagline, description: input.description,
          categoryId: category.id, country: input.country, websiteUrl: input.websiteUrl, contactEmail: input.contactEmail,
          timeZone: COUNTRY_TIME_ZONES[input.country] ?? "UTC",
          // Restricted categories go through manual verification before any public promotion.
          verificationStatus: category.restricted ? "pending" : "unverified",
        })
        .returning();
      await tx.insert(businessMembers).values({ businessId: b!.id, userId: user.id, role: "owner", acceptedAt: new Date() });
      await tx.insert(auditLogs).values({
        actorId: user.id, businessId: b!.id, action: "business.created", targetType: "business", targetId: b!.id,
        metadata: { slug, category: category.slug }, requestId: req.id,
      });
      return b!;
    });
    return reply.status(201).send({ business: created });
  });

  // ── Public profile ──
  app.get("/businesses/:slug", { schema: { tags: ["businesses"], params: slugParam } }, async (req) => {
    const rows = await db
      .select({ b: businesses, category: categories })
      .from(businesses)
      .leftJoin(categories, eq(categories.id, businesses.categoryId))
      .where(sql`lower(${businesses.slug}) = ${req.params.slug.toLowerCase()}`)
      .limit(1);
    const row = rows[0];
    if (!row || row.b.status === "closed" || row.b.status === "suspended") throw notFound("Business");
    const { b } = row;
    const [[followers], [following], [published]] = await Promise.all([
      db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(eq(businessFollows.businessId, b.id)),
      req.user
        ? db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(and(eq(businessFollows.businessId, b.id), eq(businessFollows.userId, req.user.id)))
        : Promise.resolve([{ n: 0 }]),
      db.select({ n: sql<number>`count(*)::int`, likes: sql<number>`coalesce(sum(${videos.likeCount}),0)::int` }).from(videos)
        .where(and(eq(videos.businessId, b.id), eq(videos.status, "published"), eq(videos.moderationStatus, "approved"), eq(videos.visibility, "public"))),
    ]);
    const [sub] = req.user ? await db.select().from(businessSubscriptions).where(and(eq(businessSubscriptions.businessId, b.id), eq(businessSubscriptions.userId, req.user.id))).limit(1) : [];
    const blocks = req.user ? await db.select().from(businessBlocks).where(and(eq(businessBlocks.businessId, b.id), eq(businessBlocks.userId, req.user.id))) : [];
    const [conv] = req.user ? await db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.businessId, b.id), eq(conversations.userId, req.user.id))).limit(1) : [];
    const [metrics] = await db.select().from(businessFulfillmentMetrics).where(eq(businessFulfillmentMetrics.businessId, b.id));
    const rel = metrics ? reliability(metrics) : { show: false, onTimeRate: null };
    const [membership] = req.user
      ? await db.select({ id: businessMembers.id }).from(businessMembers)
          .where(and(eq(businessMembers.businessId, b.id), eq(businessMembers.userId, req.user.id), eq(businessMembers.status, "active"))).limit(1)
      : [];
    return {
      business: {
        id: b.id, name: b.name, slug: b.slug, tagline: b.tagline, description: b.description, country: b.country,
        logoUrl: b.logoUrl, coverUrl: b.coverUrl, websiteUrl: b.websiteUrl,
        verificationStatus: b.verificationStatus, createdAt: b.createdAt,
        // X1: exactly which checks are current, in plain words.
        verifications: await publicVerifications(db, b.id),
        category: row.category ? { slug: row.category.slug, name: row.category.name } : null,
        stats: { followers: followers?.n ?? 0, videos: published?.n ?? 0, likes: published?.likes ?? 0 },
        viewer: {
          following: (following?.n ?? 0) > 0, isMember: !!membership, subscribed: sub?.status === "subscribed",
          blocked: blocks.some((x) => x.blockedBy === "user"), canMessage: !blocks.length, conversationId: conv?.id ?? null,
        },
        // Shown only once there are enough prizes due to be meaningful (see domain reliability()).
        prizeReliability: rel.show && metrics ? { onTimeRate: rel.onTimeRate, dueCases: metrics.dueCases, verifiedCompletions: metrics.verifiedCompletions, openDisputes: metrics.openDisputes } : null,
      },
    };
  });

  // ── Private workspace (Studio) ──
  app.get("/businesses/:id/workspace", { schema: { tags: ["businesses"], params: businessIdParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const [cat] = access.business.categoryId
      ? await db.select().from(categories).where(eq(categories.id, access.business.categoryId)).limit(1)
      : [];
    const [{ teamSize } = { teamSize: 0 }] = await db
      .select({ teamSize: sql<number>`count(*)::int` })
      .from(businessMembers)
      .where(and(eq(businessMembers.businessId, access.businessId), eq(businessMembers.status, "active")));
    return {
      business: { ...access.business, category: cat ? { slug: cat.slug, name: cat.name } : null },
      membership: { memberId: access.memberId, role: access.role, permissions: [...access.permissions] },
      teamSize,
    };
  });

  app.patch("/businesses/:id", { schema: { tags: ["businesses"], params: businessIdParam, body: updateBusinessSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.profile.edit");
    const { categorySlug, ...rest } = req.body;
    if (rest.city) {
      const city = getCity(rest.city);
      if (!city || city.country !== access.business.country) throw new DomainError(ErrorCode.VALIDATION, "Choose a city in your business's country.", [{ path: "city", message: "Unknown city" }]);
    }
    const patch: Partial<typeof businesses.$inferInsert> = { ...rest };
    if (categorySlug) patch.categoryId = (await categoryBySlug(categorySlug)).id;
    const changed = Object.keys(req.body);
    if (changed.length === 0) return { business: access.business };
    const [updated] = await db.update(businesses).set(patch).where(eq(businesses.id, access.businessId)).returning();
    await audit(db, req, { action: "business.updated", targetType: "business", targetId: access.businessId, businessId: access.businessId, metadata: { fields: changed } });
    return { business: updated };
  });

  // ── Team & roles ──
  app.get("/businesses/:id/members", { schema: { tags: ["team"], params: businessIdParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const canSeeEmails = access.permissions.has("business.members.manage");
    const rows = await db
      .select({ m: businessMembers, p: userProfiles, email: users.email })
      .from(businessMembers)
      .innerJoin(userProfiles, eq(userProfiles.userId, businessMembers.userId))
      .innerJoin(users, eq(users.id, businessMembers.userId))
      .where(and(eq(businessMembers.businessId, access.businessId), ne(businessMembers.status, "removed")))
      .orderBy(businessMembers.createdAt);
    return {
      data: rows.map(({ m, p, email }) => ({
        id: m.id,
        userId: m.userId,
        role: m.role,
        status: m.status,
        permissions: [...effectivePermissions(m.role, m.permissionOverrides as PermissionOverrides | null)],
        permissionOverrides: m.permissionOverrides,
        handle: p.handle,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        email: canSeeEmails ? email : undefined,
        joinedAt: m.acceptedAt,
        isYou: m.id === access.memberId,
      })),
    };
  });

  app.post("/businesses/:id/members", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["team"], params: businessIdParam, body: inviteMemberSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.members.manage");
    const { email, role, permissionOverrides } = req.body;
    if (!canAssignRole(access.role, role)) throw forbidden("You can only assign roles below your own");
    const [invitee] = await db.select({ id: users.id, status: users.status }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    if (!invitee || invitee.status === "deleted") {
      throw notFound("VYBE account for that email - ask them to sign up first (email invitations arrive with Notifications in M6)");
    }
    const [existing] = await db
      .select()
      .from(businessMembers)
      .where(and(eq(businessMembers.businessId, access.businessId), eq(businessMembers.userId, invitee.id)))
      .limit(1);
    if (existing && existing.status !== "removed") {
      throw conflict(existing.status === "invited" ? "This person already has a pending invitation" : "This person is already on the team");
    }
    const values = { role, permissionOverrides: permissionOverrides ?? null, invitedBy: req.user!.id, status: "invited" as const, acceptedAt: null };
    const [member] = existing
      ? await db.update(businessMembers).set(values).where(eq(businessMembers.id, existing.id)).returning()
      : await db.insert(businessMembers).values({ businessId: access.businessId, userId: invitee.id, ...values }).returning();
    await audit(db, req, { action: "member.invited", targetType: "business_member", targetId: member!.id, businessId: access.businessId, metadata: { role } });
    return reply.status(201).send({ member: { id: member!.id, role: member!.role, status: member!.status } });
  });

  async function loadTarget(businessId: string, memberId: string) {
    const [target] = await db
      .select()
      .from(businessMembers)
      .where(and(eq(businessMembers.id, memberId), eq(businessMembers.businessId, businessId), ne(businessMembers.status, "removed")))
      .limit(1);
    if (!target) throw notFound("Team member");
    return target;
  }

  app.patch("/businesses/:id/members/:memberId", { schema: { tags: ["team"], params: memberParams, body: updateMemberSchema } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.members.manage");
    requireStepUp(req);
    const target = await loadTarget(access.businessId, req.params.memberId);
    if (target.id === access.memberId) throw forbidden("You cannot change your own role");
    const nextRole = req.body.role ?? target.role;
    if (!canAssignRole(access.role, nextRole, target.role)) throw forbidden("You can only manage members below your own role");
    const [updated] = await db
      .update(businessMembers)
      .set({ role: nextRole, ...(req.body.permissionOverrides !== undefined ? { permissionOverrides: req.body.permissionOverrides } : {}) })
      .where(eq(businessMembers.id, target.id))
      .returning();
    await audit(db, req, {
      action: "member.updated", targetType: "business_member", targetId: target.id, businessId: access.businessId,
      metadata: { fromRole: target.role, toRole: nextRole, overridesChanged: req.body.permissionOverrides !== undefined },
    });
    return { member: { id: updated!.id, role: updated!.role, status: updated!.status } };
  });

  app.delete("/businesses/:id/members/:memberId", { schema: { tags: ["team"], params: memberParams } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const self = access.memberId === req.params.memberId; // any non-owner may leave a team
    if (!self) requireStepUp(req);
    const target = await loadTarget(access.businessId, req.params.memberId);
    if (target.role === "owner") throw forbidden("The owner cannot be removed. Transfer ownership first.");
    if (!self) {
      if (!access.permissions.has("business.members.manage")) throw forbidden();
      if (!canRemoveMember(access.role, target.role)) throw forbidden("You can only remove members below your own role");
    }
    await db.update(businessMembers).set({ status: "removed" }).where(eq(businessMembers.id, target.id));
    await audit(db, req, { action: self ? "member.left" : "member.removed", targetType: "business_member", targetId: target.id, businessId: access.businessId, metadata: { role: target.role } });
    return reply.status(204).send();
  });

  // ── Audit trail ──
  app.get("/businesses/:id/audit-logs", { schema: { tags: ["businesses"], params: businessIdParam, querystring: auditQuery } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "audit.view");
    const { before, limit } = req.query;
    const rows = await db
      .select({ log: auditLogs, actor: userProfiles })
      .from(auditLogs)
      .leftJoin(userProfiles, eq(userProfiles.userId, auditLogs.actorId))
      .where(and(eq(auditLogs.businessId, access.businessId), before ? lt(auditLogs.createdAt, new Date(before)) : undefined))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return {
      data: page.map(({ log, actor }) => ({
        id: log.id, action: log.action, targetType: log.targetType, targetId: log.targetId, metadata: log.metadata,
        createdAt: log.createdAt, actor: actor ? { handle: actor.handle, displayName: actor.displayName } : null,
      })),
      nextCursor: rows.length > limit ? page[page.length - 1]!.log.createdAt.toISOString() : null,
    };
  });
};
