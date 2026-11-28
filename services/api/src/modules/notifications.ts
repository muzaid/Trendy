import {
  broadcasts, businessBlocks, businessSubscriptions, businesses, consents, moderationCases, notificationDeliveries, notificationPreferences, notifications,
} from "@vybe/db";
import { CATEGORY_INFO, NOTIFICATION_CATEGORIES, preferencesSchema, resolvePreferences, type Preferences } from "@vybe/domain";
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { invalid, notFound } from "../lib/errors";
import { marketingConsent } from "../lib/notify";
import { requireUser } from "../lib/session";
import { readUnsubscribeToken } from "../lib/unsubscribe";
import { MemoryEmailProvider } from "../email/provider";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const LEGAL_VERSION = "2026-11";

/** Notification centre, preferences, business subscriptions and blocks. Everything here is scoped to the signed-in user. */
export const notificationRoutes: ModulePlugin = async (app, { db, config, services }) => {
  async function own(userId: string, id: string) {
    const [n] = await db.select().from(notifications).where(and(eq(notifications.id, id), eq(notifications.userId, userId))).limit(1);
    if (!n) throw notFound("Notification");
    return n;
  }
  const bump = (broadcastId: string | null, col: "opens" | "clicks" | "unsubscribes" | "reports") =>
    broadcastId ? db.update(broadcasts).set({ [col]: sql`${broadcasts[col]} + 1` }).where(eq(broadcasts.id, broadcastId)) : Promise.resolve();

  async function setSubscription(userId: string, businessId: string, status: "subscribed" | "unsubscribed", source: string) {
    await db.insert(businessSubscriptions).values({ userId, businessId, status, source })
      .onConflictDoUpdate({ target: [businessSubscriptions.userId, businessSubscriptions.businessId], set: { status, source, updatedAt: new Date() } });
  }

  // ── Notification centre ──

  app.get("/me/notifications", { schema: { tags: ["notifications"], querystring: z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }) } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ n: notifications, bName: businesses.name, bSlug: businesses.slug, bId: businesses.id }).from(notifications)
      .leftJoin(broadcasts, eq(broadcasts.id, notifications.broadcastId)).leftJoin(businesses, eq(businesses.id, broadcasts.businessId))
      .where(and(eq(notifications.userId, user.id), eq(notifications.inAppVisible, true), req.query.before ? lt(notifications.createdAt, new Date(req.query.before)) : undefined))
      .orderBy(desc(notifications.createdAt)).limit(req.query.limit + 1);
    const page = rows.slice(0, req.query.limit);
    return {
      data: page.map(({ n, bName, bSlug, bId }) => ({
        id: n.id, type: n.type, category: n.category, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt,
        fromBusiness: n.broadcastId && bId ? { id: bId, name: bName, slug: bSlug } : null,
      })),
      nextBefore: rows.length > req.query.limit ? page[page.length - 1]!.n.createdAt.toISOString() : null,
    };
  });

  app.get("/me/notifications/unread-count", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, user.id), eq(notifications.inAppVisible, true), isNull(notifications.readAt)));
    return { count: r?.n ?? 0 };
  });

  app.post("/me/notifications/:id/read", { schema: { tags: ["notifications"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const n = await own(user.id, req.params.id);
    if (!n.readAt) {
      await db.update(notifications).set({ readAt: new Date() }).where(eq(notifications.id, n.id));
      await bump(n.broadcastId, "opens");
    }
    return { ok: true };
  });

  /** Opening a notification's link: counts as read + click (aggregate only for broadcasts). */
  app.post("/me/notifications/:id/click", { schema: { tags: ["notifications"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const n = await own(user.id, req.params.id);
    const now = new Date();
    await db.update(notifications).set({ readAt: n.readAt ?? now, clickedAt: n.clickedAt ?? now }).where(eq(notifications.id, n.id));
    if (!n.readAt) await bump(n.broadcastId, "opens");
    if (!n.clickedAt) await bump(n.broadcastId, "clicks");
    return { link: n.link };
  });

  app.post("/me/notifications/read-all", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    const opened = await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt))).returning({ b: notifications.broadcastId });
    const perBroadcast = new Map<string, number>();
    for (const o of opened) if (o.b) perBroadcast.set(o.b, (perBroadcast.get(o.b) ?? 0) + 1);
    for (const [id, k] of perBroadcast) await db.update(broadcasts).set({ opens: sql`${broadcasts.opens} + ${k}` }).where(eq(broadcasts.id, id));
    return { ok: true };
  });

  /** "Stop updates from this business" straight from a broadcast. */
  app.post("/me/notifications/:id/unsubscribe", { schema: { tags: ["notifications"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const n = await own(user.id, req.params.id);
    if (!n.broadcastId) throw invalid("This notification isn't from a business update.");
    const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, n.broadcastId));
    await setSubscription(user.id, b!.businessId, "unsubscribed", "notification");
    await bump(n.broadcastId, "unsubscribes");
    return { ok: true };
  });

  /** Report a broadcast as spam/abuse: unsubscribes, opens a moderation case, counts towards the business's report rate. */
  app.post("/me/notifications/:id/report", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["notifications"], params: idParam, body: z.object({ reason: z.enum(["spam", "scam_or_fraud", "misleading_competition", "hate_or_harassment", "other"]).default("spam") }) } }, async (req) => {
    const user = requireUser(req);
    const n = await own(user.id, req.params.id);
    if (!n.broadcastId) throw invalid("Only business updates can be reported here.");
    const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, n.broadcastId));
    const inserted = await db.insert(moderationCases).values({ targetType: "broadcast", targetId: n.broadcastId, reporterId: user.id, reason: req.body.reason }).onConflictDoNothing().returning({ id: moderationCases.id });
    await setSubscription(user.id, b!.businessId, "unsubscribed", "report");
    if (inserted.length) await bump(n.broadcastId, "reports");
    return { ok: true };
  });

  // ── Preferences ──

  app.get("/me/notification-preferences", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    const [row] = await db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, user.id));
    const [subs, blocked, marketing] = await Promise.all([
      db.select({ s: businessSubscriptions, name: businesses.name, slug: businesses.slug, logoUrl: businesses.logoUrl }).from(businessSubscriptions)
        .innerJoin(businesses, eq(businesses.id, businessSubscriptions.businessId)).where(eq(businessSubscriptions.userId, user.id)).orderBy(businesses.name),
      db.select({ id: businesses.id, name: businesses.name, slug: businesses.slug }).from(businessBlocks)
        .innerJoin(businesses, eq(businesses.id, businessBlocks.businessId)).where(and(eq(businessBlocks.userId, user.id), eq(businessBlocks.blockedBy, "user"))),
      marketingConsent(db, [user.id]),
    ]);
    return {
      preferences: resolvePreferences(row?.prefs as Partial<Preferences> | undefined),
      categories: NOTIFICATION_CATEGORIES.map((c) => ({ key: c, ...CATEGORY_INFO[c] })),
      channels: [
        { key: "in_app", label: "In VYBE", available: true },
        { key: "email", label: "Email", available: true, note: user.email },
        { key: "push", label: "Push", available: false, note: "Arrives with the mobile app" },
      ],
      marketingEmail: marketing.get(user.id) ?? false,
      subscriptions: subs.map(({ s, name, slug, logoUrl }) => ({ businessId: s.businessId, name, slug, logoUrl, status: s.status, since: s.updatedAt })),
      blocked,
    };
  });

  app.patch("/me/notification-preferences", { schema: { tags: ["notifications"], body: preferencesSchema } }, async (req) => {
    const user = requireUser(req);
    const [row] = await db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, user.id));
    const current = resolvePreferences(row?.prefs as Partial<Preferences> | undefined);
    const { marketingEmail, ...rest } = req.body;
    const next = resolvePreferences({
      channels: { ...current.channels, ...Object.fromEntries(Object.entries(rest.channels ?? {}).map(([k, v]) => [k, { ...current.channels[k as keyof typeof current.channels], ...v }])) } as Preferences["channels"],
      quietHours: rest.quietHours ?? current.quietHours,
      maxAnnouncementsPerWeek: rest.maxAnnouncementsPerWeek ?? current.maxAnnouncementsPerWeek,
    });
    await db.insert(notificationPreferences).values({ userId: user.id, prefs: next as unknown as Record<string, unknown> })
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: { prefs: next as unknown as Record<string, unknown>, updatedAt: new Date() } });
    if (marketingEmail !== undefined) {
      const was = (await marketingConsent(db, [user.id])).get(user.id) ?? false;
      if (was !== marketingEmail) await db.insert(consents).values({ userId: user.id, kind: "marketing", granted: marketingEmail, documentVersion: LEGAL_VERSION });
    }
    return { preferences: next };
  });

  // ── Business subscriptions ("Get updates") and blocks ──

  app.put("/businesses/:id/subscription", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["notifications"], params: idParam, body: z.object({ subscribed: z.boolean() }) } }, async (req) => {
    const user = requireUser(req);
    const [b] = await db.select({ id: businesses.id, status: businesses.status }).from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b || b.status === "closed") throw notFound("Business");
    if (req.body.subscribed) {
      const [blocked] = await db.select().from(businessBlocks).where(and(eq(businessBlocks.userId, user.id), eq(businessBlocks.businessId, b.id))).limit(1);
      if (blocked) throw invalid(blocked.blockedBy === "user" ? "Unblock this business first." : "You can't subscribe to this business.");
    }
    await setSubscription(user.id, b.id, req.body.subscribed ? "subscribed" : "unsubscribed", "profile");
    return { subscribed: req.body.subscribed };
  });

  app.delete("/businesses/:id/block", { schema: { tags: ["notifications"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    await db.delete(businessBlocks).where(and(eq(businessBlocks.userId, user.id), eq(businessBlocks.businessId, req.params.id), eq(businessBlocks.blockedBy, "user")));
    return { ok: true };
  });

  /** One-click unsubscribe from a broadcast email (no login; signed token). */
  app.post("/unsubscribe", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["notifications"], body: z.object({ token: z.string().min(10).max(300) }) } }, async (req) => {
    const t = readUnsubscribeToken(config.sessionSecret, req.body.token);
    if (!t) throw invalid("This unsubscribe link isn't valid.");
    const [b] = await db.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, t.businessId));
    if (!b) throw notFound("Business");
    await setSubscription(t.userId, t.businessId, "unsubscribed", "email");
    return { business: b.name };
  });

  /** RFC 8058 one-click endpoint used by mail clients (List-Unsubscribe-Post). Body is form-encoded and ignored. */
  await app.register(async (oneClick) => {
    oneClick.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 1024 }, (_req, _body, done) => done(null, {}));
    oneClick.post("/unsubscribe/one-click", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["notifications"], querystring: z.object({ token: z.string().min(10).max(300) }) } }, async (req, reply) => {
      const t = readUnsubscribeToken(config.sessionSecret, (req.query as { token: string }).token);
      if (!t) return reply.status(400).send({ error: { code: "invalid", message: "Invalid token" } });
      await setSubscription(t.userId, t.businessId, "unsubscribed", "email");
      return reply.status(200).send({ ok: true });
    });
  });

  /** Recent delivery log for the signed-in user (transparency: what we sent or held back, and why). */
  app.get("/me/notification-deliveries", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ d: notificationDeliveries, title: notifications.title }).from(notificationDeliveries)
      .innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
      .where(and(eq(notificationDeliveries.userId, user.id), inArray(notificationDeliveries.channel, ["email"])))
      .orderBy(desc(notificationDeliveries.createdAt)).limit(30);
    return { data: rows.map(({ d, title }) => ({ id: d.id, title, channel: d.channel, status: d.status, reason: d.reason, scheduledFor: d.scheduledFor, sentAt: d.sentAt, createdAt: d.createdAt })) };
  });

  // ── Development mailbox (MOCK email provider) ──
  if (config.env !== "production" && services.email instanceof MemoryEmailProvider) {
    const mock = services.email;
    /** ⚠️ DEVELOPMENT ONLY — the mock email provider's outbox. Not registered in production. */
    app.get("/dev/mail", { schema: { tags: ["dev"], querystring: z.object({ to: z.string().max(254).optional() }) } }, async (req) => ({
      provider: mock.name,
      data: mock.sent.filter((m) => !req.query.to || m.to.toLowerCase() === req.query.to.toLowerCase()).slice(0, 50),
    }));
  }
};
