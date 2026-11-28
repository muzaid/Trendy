import {
  appeals, businessMembers, businesses, countries, countryPolicies, enforcementActions, moderationCases, userProfiles, users,
} from "@vybe/db";
import {
  ACTIONS_FOR, appealDecisionSchema, appealSchema, canAppeal, casePriority, decisionSchema, MODERATION_TARGETS, POLICY_FEATURE_KEYS, POLICY_FEATURES,
  policyUpdateSchema, STRIKE_ACTIONS, verificationDecisionSchema, type ModerationTarget,
} from "@vybe/domain";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { notify } from "../../lib/notify";
import { requireBusinessAccess, requireUser } from "../../lib/session";
import { requireStaff } from "../admin";
import type { ModulePlugin } from "../types";
import { activeStrikes, applyAction, applyRepeatOffenderPolicy, loadTarget, notifyEnforcement, reverseAction } from "./service";

const idParam = z.object({ id: z.string().uuid() });

export const trustRoutes: ModulePlugin = async (app, { db }) => {
  const staffIds = async () => (await db.select({ id: users.id }).from(users).where(inArray(users.platformRole, ["moderator", "admin"]))).map((u) => u.id);

  // ───────────── Moderation queue ─────────────

  app.get("/admin/moderation", { schema: { tags: ["trust"], querystring: z.object({ status: z.enum(["open", "closed"]).default("open"), type: z.enum(MODERATION_TARGETS).optional() }) } }, async (req) => {
    requireStaff(req);
    const statusFilter = req.query.status === "open" ? inArray(moderationCases.status, ["open", "in_review"]) : inArray(moderationCases.status, ["actioned", "dismissed"]);
    const rows = await db.select().from(moderationCases).where(and(statusFilter, req.query.type ? eq(moderationCases.targetType, req.query.type) : undefined))
      .orderBy(desc(moderationCases.createdAt)).limit(500);
    const groups = new Map<string, typeof rows>();
    for (const r of rows) groups.set(`${r.targetType}:${r.targetId}`, [...(groups.get(`${r.targetType}:${r.targetId}`) ?? []), r]);
    const items = [];
    for (const [, cases] of groups) {
      const type = cases[0]!.targetType as ModerationTarget;
      const t = await loadTarget(db, type, cases[0]!.targetId);
      const reasons = [...new Set(cases.map((c) => c.reason))];
      const reports = cases.filter((c) => c.source === "user_report").length;
      items.push({
        targetType: type, targetId: cases[0]!.targetId, target: t.preview, exists: t.exists,
        reasons, reports, automated: cases.some((c) => c.source === "automated"), details: cases.map((c) => c.details).filter(Boolean).slice(0, 5),
        firstReportedAt: cases.reduce((m, c) => (c.createdAt < m ? c.createdAt : m), cases[0]!.createdAt),
        priority: casePriority(reasons, Math.max(1, reports), cases.some((c) => c.source === "automated")),
        actions: ACTIONS_FOR[type] ?? ["dismiss"],
        subject: { userId: t.subjectUserId, businessId: t.subjectBusinessId, priorStrikes: t.subjectUserId ? await activeStrikes(db, { userId: t.subjectUserId }) : 0 },
        decision: req.query.status === "closed" ? { status: cases[0]!.status, decision: cases[0]!.decision, at: cases[0]!.updatedAt } : null,
      });
    }
    items.sort((a, b) => b.priority - a.priority || a.firstReportedAt.getTime() - b.firstReportedAt.getTime());
    const [counts] = await db.select({ open: sql<number>`count(distinct (${moderationCases.targetType}, ${moderationCases.targetId})) filter (where ${moderationCases.status} in ('open','in_review'))::int` }).from(moderationCases);
    const [ap] = await db.select({ n: sql<number>`count(*)::int` }).from(appeals).where(eq(appeals.status, "open"));
    const [vf] = await db.select({ n: sql<number>`count(*)::int` }).from(businesses).where(eq(businesses.verificationStatus, "pending"));
    return { data: items.slice(0, 100), counts: { open: counts?.open ?? 0, appeals: ap?.n ?? 0, verification: vf?.n ?? 0 } };
  });

  /** Decide on everything reported about one target. Immutable enforcement record + audit + notification. */
  app.post("/admin/moderation/decide", { schema: { tags: ["trust"], body: decisionSchema.extend({ targetType: z.enum(MODERATION_TARGETS), targetId: z.string().uuid() }) } }, async (req) => {
    const staff = requireStaff(req);
    const { targetType, targetId, action, policy, note } = req.body;
    if (!ACTIONS_FOR[targetType].includes(action)) throw invalid(`"${action}" doesn't apply to a ${targetType.replace("_", " ")}.`);
    const t = await loadTarget(db, targetType, targetId);
    if (!t.exists) throw notFound("Reported item");
    if ((action === "restrict_account" || action === "suspend_account") && t.subjectUserId) {
      const [u] = await db.select({ role: users.platformRole }).from(users).where(eq(users.id, t.subjectUserId));
      if (u?.role !== "user") throw forbidden("Staff accounts can't be actioned from the queue.");
    }
    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const changed = await applyAction(tx, targetType, targetId, action, t, now);
      const strike = STRIKE_ACTIONS.includes(action);
      const [e] = await tx.insert(enforcementActions).values({
        targetType, targetId, subjectUserId: t.subjectUserId, subjectBusinessId: t.subjectBusinessId, action, policy, note, strike, decidedBy: staff.id, decidedAt: now,
      }).returning();
      const decided = await tx.update(moderationCases).set({ status: action === "dismiss" ? "dismissed" : "actioned", decision: action, reviewerId: staff.id, enforcementId: e!.id })
        .where(and(eq(moderationCases.targetType, targetType), eq(moderationCases.targetId, targetId), inArray(moderationCases.status, ["open", "in_review"]))).returning({ reporterId: moderationCases.reporterId });
      return { e: e!, changed, reporters: decided.map((d) => d.reporterId).filter((x): x is string => !!x), strike };
    });
    await audit(db, req, { action: `moderation.${action}`, targetType, targetId, businessId: t.subjectBusinessId, metadata: { policy, enforcementId: result.e.id } });
    if (result.strike && t.subjectUserId) await notifyEnforcement(db, t.subjectUserId, result.e);
    const escalated = result.strike ? await applyRepeatOffenderPolicy(db, t, now) : [];
    // Reporters learn the report was reviewed — never the outcome details.
    await notify(db, result.reporters, { type: "report.reviewed", title: "We reviewed your report", body: "Thanks for helping keep VYBE safe.", dedupeKey: `reviewed:${targetType}:${targetId}:${result.e.id}` });
    return { enforcementId: result.e.id, escalated };
  });

  // ───────────── Enforcement history & appeals (people and businesses) ─────────────

  /** Decisions affecting me or a business I own/administer, with appeal status. */
  app.get("/me/enforcement", { schema: { tags: ["trust"] } }, async (req) => {
    const u = requireUser(req);
    const managed = (await db.select({ id: businessMembers.businessId }).from(businessMembers)
      .where(and(eq(businessMembers.userId, u.id), eq(businessMembers.status, "active"), inArray(businessMembers.role, ["owner", "admin"])))).map((m) => m.id);
    const rows = await db.select({ e: enforcementActions, a: appeals, b: businesses.name }).from(enforcementActions)
      .leftJoin(appeals, eq(appeals.enforcementId, enforcementActions.id))
      .leftJoin(businesses, eq(businesses.id, enforcementActions.subjectBusinessId))
      .where(and(or(eq(enforcementActions.subjectUserId, u.id), managed.length ? inArray(enforcementActions.subjectBusinessId, managed) : undefined),
        inArray(enforcementActions.action, ["remove", "restrict_account", "suspend_account", "restrict_business", "suspend_business"])))
      .orderBy(desc(enforcementActions.decidedAt)).limit(100);
    const now = new Date();
    return {
      data: rows.map(({ e, a, b }) => ({
        id: e.id, targetType: e.targetType, action: e.action, policy: e.policy, note: e.note, automatic: e.automatic, decidedAt: e.decidedAt, reversedAt: e.reversedAt,
        business: e.subjectBusinessId ? { id: e.subjectBusinessId, name: b } : null,
        appeal: a ? { id: a.id, status: a.status, statement: a.statement, note: a.note, decidedAt: a.decidedAt } : null,
        canAppeal: !e.reversedAt && canAppeal(e.decidedAt, !!a, now).ok,
      })),
      strikes: await activeStrikes(db, { userId: u.id }),
    };
  });

  app.post("/enforcement/:id/appeal", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } }, schema: { tags: ["trust"], params: idParam, body: appealSchema } }, async (req, reply) => {
    const u = requireUser(req);
    const [e] = await db.select().from(enforcementActions).where(eq(enforcementActions.id, req.params.id)).limit(1);
    if (!e) throw notFound("Decision");
    let allowed = e.subjectUserId === u.id;
    if (!allowed && e.subjectBusinessId) {
      const [m] = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, e.subjectBusinessId), eq(businessMembers.userId, u.id), eq(businessMembers.status, "active"), inArray(businessMembers.role, ["owner", "admin"])));
      allowed = !!m;
    }
    if (!allowed) throw notFound("Decision");
    if (e.reversedAt) throw conflict("This decision was already reversed.");
    const [existing] = await db.select({ id: appeals.id }).from(appeals).where(eq(appeals.enforcementId, e.id));
    const check = canAppeal(e.decidedAt, !!existing, new Date());
    if (!check.ok) throw conflict(check.reason);
    const [a] = await db.insert(appeals).values({ enforcementId: e.id, appellantUserId: u.id, statement: req.body.statement }).onConflictDoNothing().returning();
    if (!a) throw conflict("This decision has already been appealed.");
    await notify(db, await staffIds(), { type: "ops.appeal", title: "New appeal to review", link: "/admin/moderation?tab=appeals", dedupeKey: `appeal:${a.id}` });
    return reply.status(201).send({ appeal: { id: a.id, status: a.status } });
  });

  app.get("/admin/appeals", { schema: { tags: ["trust"], querystring: z.object({ status: z.enum(["open", "upheld", "overturned"]).default("open") }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ a: appeals, e: enforcementActions, who: userProfiles.displayName, handle: userProfiles.handle }).from(appeals)
      .innerJoin(enforcementActions, eq(enforcementActions.id, appeals.enforcementId))
      .innerJoin(userProfiles, eq(userProfiles.userId, appeals.appellantUserId))
      .where(eq(appeals.status, req.query.status)).orderBy(asc(appeals.createdAt)).limit(100);
    const data = [];
    for (const { a, e, who, handle } of rows) {
      const t = await loadTarget(db, e.targetType as ModerationTarget, e.targetId);
      const [decider] = e.decidedBy ? await db.select({ name: userProfiles.displayName }).from(userProfiles).where(eq(userProfiles.userId, e.decidedBy)) : [];
      data.push({
        id: a.id, statement: a.statement, status: a.status, createdAt: a.createdAt, note: a.note, appellant: { displayName: who, handle },
        enforcement: { id: e.id, targetType: e.targetType, action: e.action, policy: e.policy, note: e.note, decidedAt: e.decidedAt, automatic: e.automatic, decidedBy: e.decidedBy, decidedByName: decider?.name ?? (e.automatic ? "Automatic (repeat-offender policy)" : null) },
        target: t.preview,
      });
    }
    return { data };
  });

  /** Appeals are reviewed by a different moderator than the one who made the decision. */
  app.post("/admin/appeals/:id/decide", { schema: { tags: ["trust"], params: idParam, body: appealDecisionSchema } }, async (req) => {
    const staff = requireStaff(req);
    const [row] = await db.select({ a: appeals, e: enforcementActions }).from(appeals).innerJoin(enforcementActions, eq(enforcementActions.id, appeals.enforcementId)).where(eq(appeals.id, req.params.id));
    if (!row) throw notFound("Appeal");
    if (row.a.status !== "open") throw conflict("This appeal was already decided.");
    if (row.e.decidedBy === staff.id) throw conflict("A different moderator must review an appeal of your own decision.");
    const now = new Date();
    await db.transaction(async (tx) => {
      const done = await tx.update(appeals).set({ status: req.body.outcome, decidedBy: staff.id, decidedAt: now, note: req.body.note }).where(and(eq(appeals.id, row.a.id), eq(appeals.status, "open"))).returning();
      if (!done.length) throw conflict("This appeal was already decided.");
      if (req.body.outcome === "overturned") {
        await reverseAction(tx, row.e);
        await tx.update(enforcementActions).set({ reversedAt: now, reversedBy: staff.id }).where(and(eq(enforcementActions.id, row.e.id), isNull(enforcementActions.reversedAt)));
      }
    });
    await audit(db, req, { action: `appeal.${req.body.outcome}`, targetType: "enforcement", targetId: row.e.id, businessId: row.e.subjectBusinessId, metadata: { appealId: row.a.id } });
    await notify(db, [row.a.appellantUserId], {
      type: "security.appeal_decided", title: req.body.outcome === "overturned" ? "Your appeal was successful" : "Your appeal was reviewed",
      body: req.body.outcome === "overturned" ? `We reversed the decision. ${req.body.note}` : `The decision stands. ${req.body.note}`, link: "/me/appeals", dedupeKey: `appeal-decided:${row.a.id}`,
    });
    return { status: req.body.outcome };
  });

  // ───────────── Business verification ─────────────

  app.post("/businesses/:id/verification-request", { schema: { tags: ["trust"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "business.settings.manage");
    if (access.business.verificationStatus === "verified" || access.business.verificationStatus === "pending") throw conflict("Verification is already " + access.business.verificationStatus + ".");
    await db.update(businesses).set({ verificationStatus: "pending" }).where(eq(businesses.id, access.businessId));
    await audit(db, req, { action: "business.verification_requested", targetType: "business", targetId: access.businessId, businessId: access.businessId });
    return { verificationStatus: "pending" };
  });

  app.get("/admin/verification", { schema: { tags: ["trust"] } }, async (req) => {
    requireStaff(req);
    const rows = await db.select({ b: businesses, owner: userProfiles.displayName }).from(businesses).innerJoin(userProfiles, eq(userProfiles.userId, businesses.ownerUserId))
      .where(eq(businesses.verificationStatus, "pending")).orderBy(asc(businesses.updatedAt));
    return { data: rows.map(({ b, owner }) => ({ id: b.id, name: b.name, slug: b.slug, country: b.country, websiteUrl: b.websiteUrl, contactEmail: b.contactEmail, createdAt: b.createdAt, owner })) };
  });

  app.post("/admin/businesses/:id/verification", { schema: { tags: ["trust"], params: idParam, body: verificationDecisionSchema } }, async (req) => {
    requireStaff(req);
    const [b] = await db.select().from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b) throw notFound("Business");
    if (b.verificationStatus !== "pending") throw conflict("This business isn't waiting for verification.");
    await db.update(businesses).set({ verificationStatus: req.body.decision }).where(eq(businesses.id, b.id));
    await audit(db, req, { action: `business.verification_${req.body.decision}`, targetType: "business", targetId: b.id, businessId: b.id, metadata: { note: req.body.note } });
    await notify(db, [b.ownerUserId], {
      type: "business.verification", title: req.body.decision === "verified" ? `${b.name} is now verified` : `${b.name} wasn't verified`, body: req.body.note,
      link: `/studio/${b.id}/profile`, dedupeKey: `verification:${b.id}:${Date.now()}`,
    });
    return { verificationStatus: req.body.decision };
  });

  // ───────────── Policy engine (country × feature, versioned) ─────────────

  app.get("/admin/policies", { schema: { tags: ["trust"] } }, async (req) => {
    const staff = requireStaff(req);
    const [cs, rows] = await Promise.all([
      db.select().from(countries).orderBy(asc(countries.name)),
      db.select().from(countryPolicies).orderBy(asc(countryPolicies.policyVersion)),
    ]);
    const now = new Date();
    return {
      canEdit: staff.platformRole === "admin",
      features: POLICY_FEATURE_KEYS.map((k) => ({ key: k, ...POLICY_FEATURES[k] })),
      countries: cs.map((c) => ({
        code: c.code, name: c.name,
        policies: Object.fromEntries(POLICY_FEATURE_KEYS.map((k) => {
          const hist = rows.filter((r) => r.countryCode === c.code && r.featureKey === k);
          const cur = hist.filter((r) => r.effectiveAt <= now).at(-1);
          return [k, cur ? { enabled: cur.enabled, minAge: cur.ageRule?.min ?? null, version: cur.policyVersion, notes: cur.notes, effectiveAt: cur.effectiveAt, versions: hist.length } : null];
        })),
      })),
    };
  });

  /** Admins only (not moderators). Every change is a new immutable version with a reason. */
  app.post("/admin/policies", { schema: { tags: ["trust"], body: policyUpdateSchema } }, async (req) => {
    const staff = requireStaff(req);
    if (staff.platformRole !== "admin") throw forbidden("Only platform admins can change country policy.");
    const { countryCode, featureKey, enabled, minAge, notes } = req.body;
    if (!POLICY_FEATURES[featureKey].ageRule && minAge != null) throw invalid("This feature has no age rule.");
    const [last] = await db.select({ v: sql<number>`coalesce(max(${countryPolicies.policyVersion}), 0)::int` }).from(countryPolicies)
      .where(and(eq(countryPolicies.countryCode, countryCode), eq(countryPolicies.featureKey, featureKey)));
    const [row] = await db.insert(countryPolicies).values({
      countryCode, featureKey, enabled, ageRule: minAge != null ? { min: minAge } : null, policyVersion: (last?.v ?? 0) + 1, notes: `${notes} — by ${staff.displayName}`,
    }).returning();
    await audit(db, req, { action: "policy.changed", targetType: "country_policy", targetId: row!.id, metadata: { countryCode, featureKey, enabled, minAge: minAge ?? null, version: row!.policyVersion } });
    return { policy: row };
  });

  app.get("/admin/policies/history", { schema: { tags: ["trust"], querystring: z.object({ country: z.string().length(2), feature: z.enum(POLICY_FEATURE_KEYS) }) } }, async (req) => {
    requireStaff(req);
    const rows = await db.select().from(countryPolicies).where(and(eq(countryPolicies.countryCode, req.query.country), eq(countryPolicies.featureKey, req.query.feature))).orderBy(desc(countryPolicies.policyVersion));
    return { data: rows.map((r) => ({ version: r.policyVersion, enabled: r.enabled, minAge: r.ageRule?.min ?? null, notes: r.notes, effectiveAt: r.effectiveAt })) };
  });
};
