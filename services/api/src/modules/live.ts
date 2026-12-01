import {
  businessMembers, businessSubscriptions, businesses, competitions, liveEvents, liveMessages, livePresence, liveTimeouts, mediaAssets, moderationCases, products,
  userProfiles, users, videos, type LiveEvent,
} from "@vybe/db";
import {
  ageOn, LIVE_BROADCAST_LABEL, canTransitionLive, chatBlocked, disclosureLines, formatMoney, liveChatSchema, liveEventV2Schema, liveSettingsSchema, pinDisclosure,
  replayAvailable, type LiveBroadcastType, type LiveStatus,
} from "@vybe/domain";
import { livePinEvents } from "@vybe/db";
import { liveAccess } from "../lib/live-access";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, DomainError, ErrorCode, forbidden, invalid, notFound } from "../lib/errors";
import { mediaUrl } from "../lib/media-url";
import { notify } from "../lib/notify";
import { featurePolicy, requireFeature } from "../lib/policy";
import { hashIp, requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import { loadProducts, publicProduct } from "./catalog/service";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const PRESENCE_WINDOW_MS = 30_000;

/** Live events (provider adapter; mock locally), moderated chat and safety controls. */
export const liveRoutes: ModulePlugin = async (app, { db, config, services }) => {
  const { loadEvent, isModerator, viewGate, fallbackPlayback, setPins, closePins } = liveAccess(db);
  async function viewers(eventId: string) {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(livePresence).where(and(eq(livePresence.eventId, eventId), gt(livePresence.seenAt, new Date(Date.now() - PRESENCE_WINDOW_MS))));
    return r?.n ?? 0;
  }
  const card = (e: LiveEvent, b: { name: string; slug: string; logoUrl: string | null; verificationStatus: string }) => ({
    id: e.id, title: e.title, status: e.status, scheduledAt: e.scheduledAt, startedAt: e.startedAt, ageRestricted: e.ageRestricted,
    broadcastType: e.broadcastType, broadcastLabel: LIVE_BROADCAST_LABEL[e.broadcastType as LiveBroadcastType] ?? "Live", replay: replayAvailable(e, new Date()),
    business: { name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: b.verificationStatus === "verified" },
  });

  // ───────────── Business side ─────────────

  app.post("/businesses/:id/live", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["live"], params: idParam, body: liveEventV2Schema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "campaigns.manage");
    if (access.business.status !== "active") throw forbidden("Your business can't schedule live events right now.");
    await requireFeature(db, "live", access.business.country);
    const at = new Date(req.body.scheduledAt);
    if (at.getTime() < Date.now() - 5 * 60_000 || at.getTime() > Date.now() + 90 * 86_400_000) throw invalid("Schedule within the next 90 days", [{ path: "scheduledAt", message: "Out of range" }]);
    const v = await services.moderation.reviewText(`${req.body.title}\n${req.body.description}`);
    if (v.status !== "approved") throw invalid("This title or description goes against our community guidelines.");
    const productIds = [...new Set(req.body.productIds)];
    if (productIds.length) {
      const ok = await db.select({ id: products.id }).from(products).where(and(inArray(products.id, productIds), eq(products.businessId, access.businessId), eq(products.status, "active")));
      if (ok.length !== productIds.length) throw invalid("Choose your own live products to pin.");
    }
    if (req.body.competitionId) {
      const [c] = await db.select().from(competitions).where(and(eq(competitions.id, req.body.competitionId), eq(competitions.businessId, access.businessId)));
      if (!c) throw invalid("Choose one of your competitions.");
    }
    const [e] = await db.insert(liveEvents).values({
      businessId: access.businessId, createdBy: req.user!.id, title: req.body.title, description: req.body.description, scheduledAt: at,
      ageRestricted: req.body.ageRestricted, productIds, pinnedProductId: productIds[0] ?? null, pinnedProductIds: productIds.slice(0, 1), competitionId: req.body.competitionId, provider: services.live.name,
      broadcastType: req.body.broadcastType, disclosures: req.body.disclosures, replayEnabled: req.body.replayEnabled,
    }).returning();
    await audit(db, req, { action: "live.scheduled", targetType: "live_event", targetId: e!.id, businessId: access.businessId });
    return reply.status(201).send({ event: e });
  });

  app.get("/businesses/:id/live", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    const rows = await db.select().from(liveEvents).where(eq(liveEvents.businessId, access.businessId)).orderBy(desc(liveEvents.scheduledAt)).limit(50);
    const policy = await featurePolicy(db, "live", access.business.country);
    return { data: rows, available: policy.allowed, provider: { name: services.live.name, mock: services.live.mock } };
  });

  async function transition(req: AnyRequest, id: string, to: LiveStatus, extra: Partial<typeof liveEvents.$inferInsert> = {}) {
    const e = await loadEvent(id);
    if (!canTransitionLive(e.status as LiveStatus, to)) throw conflict(`A ${e.status} event can't become ${to}.`);
    const [u] = await db.update(liveEvents).set({ status: to, ...extra }).where(and(eq(liveEvents.id, e.id), eq(liveEvents.status, e.status))).returning();
    if (!u) throw conflict("This event was updated by someone else. Refresh and try again.");
    await audit(db, req, { action: `live.${to}`, targetType: "live_event", targetId: e.id, businessId: e.businessId, metadata: extra.stopReason ? { reason: extra.stopReason } : undefined });
    return u;
  }

  /** Go live: creates the provider stream; ingest details are returned once and never stored. */
  app.post("/live/:id/start", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const e = await loadEvent(req.params.id);
    await requireBusinessAccess(db, req, e.businessId, "campaigns.manage");
    const [b] = await db.select().from(businesses).where(eq(businesses.id, e.businessId));
    if (b!.status !== "active") throw forbidden("Your business can't go live right now.");
    await requireFeature(db, "live", b!.country);
    const stream = await services.live.createStream(e.id);
    const u = await transition(req, e.id, "live", { startedAt: new Date(), providerStreamId: stream.streamId });
    if (u.pinnedProductIds.length) await setPins(u, u.pinnedProductIds, req.user!.id);
    // "Followed business is live" — only to people who opted in to this business's updates.
    const subs = await db.select({ userId: businessSubscriptions.userId }).from(businessSubscriptions).where(and(eq(businessSubscriptions.businessId, e.businessId), eq(businessSubscriptions.status, "subscribed")));
    await notify(db, subs.map((s) => s.userId), { type: "live.started", title: `${b!.name} is live: ${e.title}`, link: `/live/${e.id}`, dedupeKey: `live:${e.id}` });
    return { event: u, ingest: { url: stream.ingestUrl, key: stream.streamKey, mock: services.live.mock } };
  });

  app.post("/live/:id/end", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const e = await loadEvent(req.params.id);
    await requireBusinessAccess(db, req, e.businessId, "campaigns.manage");
    if (e.providerStreamId) await services.live.stopStream(e.providerStreamId);
    const endedAt = new Date();
    const u = await transition(req, e.id, "ended", { endedAt });
    await closePins(e.id, endedAt);
    return { event: u };
  });

  app.post("/live/:id/cancel", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const e = await loadEvent(req.params.id);
    await requireBusinessAccess(db, req, e.businessId, "campaigns.manage");
    return { event: await transition(req, e.id, "cancelled") };
  });

  /** Emergency stop: the business's moderators or VYBE staff can cut a stream immediately. */
  app.post("/live/:id/emergency-stop", { schema: { tags: ["live"], params: idParam, body: z.object({ reason: z.string().trim().min(5).max(300) }) } }, async (req) => {
    requireUser(req);
    const e = await loadEvent(req.params.id);
    if (!(await isModerator(req, e))) throw notFound("Live event");
    if (e.providerStreamId) await services.live.stopStream(e.providerStreamId);
    const u = await transition(req, e.id, "stopped", { endedAt: new Date(), stopReason: req.body.reason, stoppedBy: req.user!.id });
    await closePins(e.id, u.endedAt ?? new Date());
    return { event: u };
  });

  app.patch("/live/:id/settings", { schema: { tags: ["live"], params: idParam, body: liveSettingsSchema } }, async (req) => {
    const e = await loadEvent(req.params.id);
    if (!(await isModerator(req, e))) throw notFound("Live event");
    if (req.body.pinnedProductId && !e.productIds.includes(req.body.pinnedProductId)) throw invalid("Pin one of this event's products.");
    const [u] = await db.update(liveEvents).set({
      ...(req.body.slowModeSeconds !== undefined ? { slowModeSeconds: req.body.slowModeSeconds } : {}),
      ...(req.body.blockedKeywords ? { blockedKeywords: [...new Set(req.body.blockedKeywords.map((k) => k.toLowerCase()))] } : {}),
    }).where(eq(liveEvents.id, e.id)).returning();
    if (req.body.pinnedProductId !== undefined) {
      await setPins(u!, req.body.pinnedProductId ? [req.body.pinnedProductId] : [], req.user!.id);
      return { event: (await loadEvent(e.id)) };
    }
    return { event: u };
  });

  // ───────────── Viewers ─────────────

  app.get("/live", { schema: { tags: ["live"], querystring: z.object({ business: z.string().uuid().optional() }) } }, async (req) => {
    const u = req.user;
    if (u && !(await featurePolicy(db, "live", u.country, u.birthDate)).allowed) return { live: [], upcoming: [], past: [], replays: [], available: false };
    const adult = !!u && ageOn(new Date(u.birthDate)) >= 18;
    const rows = await db.select({ e: liveEvents, b: businesses }).from(liveEvents).innerJoin(businesses, eq(businesses.id, liveEvents.businessId))
      .where(and(
        req.query.business ? and(eq(liveEvents.businessId, req.query.business), inArray(liveEvents.status, ["live", "scheduled", "ended"]), gt(liveEvents.scheduledAt, new Date(Date.now() - 30 * 86_400_000)))
          : and(inArray(liveEvents.status, ["live", "scheduled"]), gt(liveEvents.scheduledAt, new Date(Date.now() - 12 * 3_600_000))),
        eq(businesses.status, "active")))
      .orderBy(asc(liveEvents.scheduledAt)).limit(60);
    const visible = rows.filter((r) => !r.e.ageRestricted || adult);
    const live = [];
    for (const r of visible.filter((x) => x.e.status === "live")) live.push({ ...card(r.e, r.b), viewers: await viewers(r.e.id) });
    // X5: replays from the last 30 days that their business chose to keep available.
    const replayRows = req.query.business ? [] : await db.select({ e: liveEvents, b: businesses }).from(liveEvents).innerJoin(businesses, eq(businesses.id, liveEvents.businessId))
      .where(and(eq(liveEvents.status, "ended"), eq(liveEvents.replayEnabled, true), gt(liveEvents.endedAt, new Date(Date.now() - 30 * 86_400_000)), eq(businesses.status, "active")))
      .orderBy(desc(liveEvents.endedAt)).limit(12);
    const replays = replayRows.filter((r) => !r.e.ageRestricted || adult).map((r) => ({ ...card(r.e, r.b), endedAt: r.e.endedAt }));
    return { live, upcoming: visible.filter((x) => x.e.status === "scheduled").map((r) => card(r.e, r.b)), past: visible.filter((x) => x.e.status === "ended").reverse().map((r) => ({ ...card(r.e, r.b), peakViewers: r.e.peakViewers })), replays, available: true };
  });

  app.get("/live/:id", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const e = await loadEvent(req.params.id);
    const b = await viewGate(req, e);
    const mod = await isModerator(req, e);
    const fallback = e.status === "live" ? await fallbackPlayback(e.businessId) : null;
    const prods = e.productIds.length ? (await loadProducts(db, e.productIds, req.user?.country ?? null)).filter((p) => p.status === "active" && p.policyStatus === "approved").map(publicProduct) : [];
    const [comp] = e.competitionId ? await db.select({ id: competitions.id, title: competitions.title }).from(competitions).where(eq(competitions.id, e.competitionId)) : [];
    const timeout = req.user ? (await db.select().from(liveTimeouts).where(and(eq(liveTimeouts.eventId, e.id), eq(liveTimeouts.userId, req.user.id))))[0] : undefined;
    // X5: each pin carries a price and availability disclosure (price when pinned vs now).
    const pinRows = e.status === "live" && e.pinnedProductIds.length
      ? await db.select().from(livePinEvents).where(and(eq(livePinEvents.eventId, e.id), inArray(livePinEvents.productId, e.pinnedProductIds), sql`${livePinEvents.unpinnedAt} is null`)) : [];
    const pins = e.pinnedProductIds.map((pid) => {
      const prod = prods.find((x) => x.id === pid);
      if (!prod) return null;
      const at = pinRows.find((r) => r.productId === pid);
      const now = prod.price ? formatMoney(prod.price.min, prod.currency) : null;
      const then = at?.priceMinor != null && at.currency ? formatMoney(at.priceMinor, at.currency) : now;
      return { productId: pid, pinnedAt: at?.pinnedAt ?? null, available: prod.availability.available, disclosure: pinDisclosure({ businessName: b.name, priceAtPin: then, priceNow: now, available: prod.availability.available }) };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    return {
      event: {
        ...card(e, b), description: e.description, endedAt: e.endedAt, stopReason: e.status === "stopped" ? "This stream was stopped for safety." : null,
        playbackUrl: e.status === "live" && e.providerStreamId ? services.live.playbackUrl(e.providerStreamId, fallback) : null,
        simulated: services.live.mock, slowModeSeconds: e.slowModeSeconds, pinnedProductId: e.pinnedProductId,
        products: prods, competition: comp ?? null, viewers: e.status === "live" ? await viewers(e.id) : 0, peakViewers: e.peakViewers,
        pinnedProductIds: e.pinnedProductIds, pins, disclosures: disclosureLines(e.disclosures), replayEnabled: e.replayEnabled,
      },
      viewer: {
        canChat: !!req.user && req.user.status === "active" && e.status === "live" && !(timeout && timeout.until > new Date()),
        timedOutUntil: timeout && timeout.until > new Date() ? timeout.until : null,
        isModerator: mod, blockedKeywords: mod ? e.blockedKeywords : undefined,
      },
    };
  });

  app.post("/live/:id/presence", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["live"], params: idParam, body: z.object({ viewerKey: z.string().min(8).max(64).optional() }).default({}) } }, async (req, reply) => {
    const e = await loadEvent(req.params.id);
    if (e.status !== "live") return reply.status(202).send({ viewers: 0 });
    await viewGate(req, e);
    const key = req.user?.id ?? `anon:${req.body.viewerKey ?? hashIp(config.sessionSecret, req.ip)}`;
    await db.insert(livePresence).values({ eventId: e.id, viewerKey: key }).onConflictDoUpdate({ target: [livePresence.eventId, livePresence.viewerKey], set: { seenAt: new Date() } });
    const n = await viewers(e.id);
    if (n > e.peakViewers) await db.update(liveEvents).set({ peakViewers: n }).where(and(eq(liveEvents.id, e.id), sql`${liveEvents.peakViewers} < ${n}`));
    return reply.status(202).send({ viewers: n });
  });

  app.get("/live/:id/chat", { schema: { tags: ["live"], params: idParam, querystring: z.object({ after: z.string().datetime().optional() }) } }, async (req) => {
    const e = await loadEvent(req.params.id);
    await viewGate(req, e);
    const mod = await isModerator(req, e);
    const rows = await db.select({ m: liveMessages, name: userProfiles.displayName, handle: userProfiles.handle }).from(liveMessages)
      .innerJoin(userProfiles, eq(userProfiles.userId, liveMessages.userId))
      .where(and(eq(liveMessages.eventId, e.id), eq(liveMessages.status, "visible"), req.query.after ? gt(liveMessages.createdAt, new Date(req.query.after)) : undefined))
      .orderBy(desc(liveMessages.createdAt)).limit(80);
    return {
      data: rows.reverse().map(({ m, name, handle }) => ({ id: m.id, body: m.body, createdAt: m.createdAt, author: { displayName: name, handle, ...(mod ? { userId: m.userId } : {}) }, isYours: m.userId === req.user?.id })),
      status: e.status,
    };
  });

  app.post("/live/:id/chat", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["live"], params: idParam, body: liveChatSchema } }, async (req, reply) => {
    const u = requireUser(req);
    const e = await loadEvent(req.params.id);
    await viewGate(req, e);
    if (u.status !== "active") throw forbidden("Your account can't chat right now.");
    if (e.status !== "live") throw conflict("Chat opens when the event is live.");
    const [t] = await db.select().from(liveTimeouts).where(and(eq(liveTimeouts.eventId, e.id), eq(liveTimeouts.userId, u.id)));
    if (t && t.until > new Date()) throw forbidden("A moderator paused your chat for a few minutes.");
    const mod = await isModerator(req, e);
    if (e.slowModeSeconds > 0 && !mod) {
      const [last] = await db.select({ at: liveMessages.createdAt }).from(liveMessages).where(and(eq(liveMessages.eventId, e.id), eq(liveMessages.userId, u.id))).orderBy(desc(liveMessages.createdAt)).limit(1);
      if (last && Date.now() - last.at.getTime() < e.slowModeSeconds * 1000) throw conflict(`Slow mode is on: one message every ${e.slowModeSeconds} seconds.`);
    }
    if (chatBlocked(req.body.body, e.blockedKeywords)) throw invalid("That message contains a word the host has blocked.");
    const v = await services.moderation.reviewText(req.body.body);
    if (v.status === "rejected") throw invalid("This message goes against our community guidelines.");
    const [m] = await db.insert(liveMessages).values({ eventId: e.id, userId: u.id, body: req.body.body, status: v.status === "flagged" ? "removed" : "visible" }).returning();
    if (v.status === "flagged") await db.insert(moderationCases).values({ targetType: "live_message", targetId: m!.id, source: "automated", reason: v.reason ?? "flagged" });
    return reply.status(201).send({ message: { id: m!.id, body: m!.body, createdAt: m!.createdAt }, held: v.status === "flagged" });
  });

  app.post("/live/messages/:id/remove", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    requireUser(req);
    const [m] = await db.select().from(liveMessages).where(eq(liveMessages.id, req.params.id)).limit(1);
    if (!m) throw notFound("Message");
    const e = await loadEvent(m.eventId);
    if (!(await isModerator(req, e))) throw notFound("Message");
    await db.update(liveMessages).set({ status: "removed" }).where(eq(liveMessages.id, m.id));
    return { ok: true };
  });

  app.post("/live/:id/timeout", { schema: { tags: ["live"], params: idParam, body: z.object({ userId: z.string().uuid(), minutes: z.number().int().min(1).max(60) }) } }, async (req) => {
    requireUser(req);
    const e = await loadEvent(req.params.id);
    if (!(await isModerator(req, e))) throw notFound("Live event");
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, req.body.userId));
    if (!target) throw notFound("User");
    const until = new Date(Date.now() + req.body.minutes * 60_000);
    await db.insert(liveTimeouts).values({ eventId: e.id, userId: target.id, until }).onConflictDoUpdate({ target: [liveTimeouts.eventId, liveTimeouts.userId], set: { until } });
    await db.update(liveMessages).set({ status: "removed" }).where(and(eq(liveMessages.eventId, e.id), eq(liveMessages.userId, target.id), gt(liveMessages.createdAt, new Date(Date.now() - 5 * 60_000))));
    return { until };
  });

  void mediaAssets;
};
