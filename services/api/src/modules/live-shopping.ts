/**
 * Expansion X5: live shopping upgrades on top of the M7 live module.
 * - Up to three pinned products at once, each with a price and availability disclosure.
 * - Captions typed by the host or a captioner; they become the replay's WebVTT track.
 * - Stream health from the provider (the mock measures nothing and says so) plus room signals VYBE measures itself.
 * - Replays for 30 days (if the business allows), with chat, captions and the pin timeline.
 * - Product taps and an after-event summary. Every number is counted from recorded rows.
 */
import { liveCaptions, liveEvents, liveMessages, livePinEvents, livePresence, liveProductTaps, products, userProfiles } from "@vybe/db";
import { LIVE_BROADCAST_LABEL, captionsToVtt, disclosureLines, LIVE_LIMITS, liveCaptionSchema, livePinsSchema, replayAvailable, type LiveBroadcastType } from "@vybe/domain";
import { and, asc, count, desc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { liveAccess } from "../lib/live-access";
import { hashIp, requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import { loadProducts, publicProduct } from "./catalog/service";
import type { ModulePlugin } from "./types";

const idParam = z.object({ id: z.string().uuid() });
const offsetSec = (at: Date, start: Date | null) => (start ? Math.max(0, Math.round((at.getTime() - start.getTime()) / 1000)) : 0);

export const liveShoppingRoutes: ModulePlugin = async (app, { db, config, services }) => {
  const { loadEvent, isModerator, viewGate, fallbackPlayback, setPins } = liveAccess(db);
  const flag = (req: AnyRequest) => requireFlag(db, "live_shopping", req.user ?? null);
  async function moderated(req: AnyRequest, id: string) {
    requireUser(req);
    await flag(req);
    const e = await loadEvent(id);
    if (!(await isModerator(req, e))) throw notFound("Live event");
    return e;
  }

  // ───────────── Pins ─────────────

  app.put("/live/:id/pins", { schema: { tags: ["live"], params: idParam, body: livePinsSchema } }, async (req) => {
    const e = await moderated(req, req.params.id);
    if (e.status !== "live" && e.status !== "scheduled") throw conflict("Pins can change only before or during the live.");
    if (req.body.productIds.some((id) => !e.productIds.includes(id))) throw invalid("Pin products chosen for this event.");
    const prods = req.body.productIds.length ? await loadProducts(db, req.body.productIds, null) : [];
    if (prods.some((p) => p.status !== "active" || p.policyStatus !== "approved")) throw invalid("One of these products isn't published.");
    await setPins(e, req.body.productIds, req.user!.id);
    await audit(db, req, { action: "live.pins_changed", targetType: "live_event", targetId: e.id, businessId: e.businessId, metadata: { productIds: req.body.productIds } });
    return { pinnedProductIds: req.body.productIds };
  });

  // ───────────── Captions ─────────────

  app.post("/live/:id/captions", { config: { rateLimit: { max: LIVE_LIMITS.captionsPerMinute, timeWindow: "1 minute" } }, schema: { tags: ["live"], params: idParam, body: liveCaptionSchema } }, async (req, reply) => {
    const e = await moderated(req, req.params.id);
    if (e.status !== "live") throw conflict("Captions can be added while the event is live.");
    const v = await services.moderation.reviewText(req.body.text);
    if (v.status === "rejected") throw invalid("This caption goes against our community guidelines.");
    const [c] = await db.insert(liveCaptions).values({ eventId: e.id, authorId: req.user!.id, text: req.body.text, status: v.status === "flagged" ? "removed" : "visible" }).returning();
    return reply.status(201).send({ caption: { id: c!.id, text: c!.text, at: c!.at }, held: v.status === "flagged" });
  });

  app.get("/live/:id/captions", { schema: { tags: ["live"], params: idParam, querystring: z.object({ after: z.string().datetime().optional() }) } }, async (req) => {
    await flag(req);
    const e = await loadEvent(req.params.id);
    await viewGate(req, e);
    const rows = await db.select().from(liveCaptions)
      .where(and(eq(liveCaptions.eventId, e.id), eq(liveCaptions.status, "visible"), req.query.after ? gt(liveCaptions.at, new Date(req.query.after)) : undefined))
      .orderBy(desc(liveCaptions.at)).limit(20);
    return { data: rows.reverse().map((c) => ({ id: c.id, text: c.text, at: c.at })) };
  });

  app.post("/live/captions/:id/remove", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    requireUser(req);
    const [c] = await db.select().from(liveCaptions).where(eq(liveCaptions.id, req.params.id));
    if (!c) throw notFound("Caption");
    await moderated(req, c.eventId);
    await db.update(liveCaptions).set({ status: "removed" }).where(eq(liveCaptions.id, c.id));
    return { ok: true };
  });

  /** The replay's caption track (WebVTT), timed from the moment the event went live. */
  app.get("/live/:id/captions.vtt", { schema: { tags: ["live"], params: idParam } }, async (req, reply) => {
    await flag(req);
    const e = await loadEvent(req.params.id);
    await viewGate(req, e);
    if (!e.startedAt) throw notFound("Captions");
    const rows = await db.select({ text: liveCaptions.text, at: liveCaptions.at }).from(liveCaptions).where(and(eq(liveCaptions.eventId, e.id), eq(liveCaptions.status, "visible"))).orderBy(asc(liveCaptions.at)).limit(5_000);
    return reply.header("content-type", "text/vtt; charset=utf-8").header("cache-control", "private, max-age=60").send(captionsToVtt(rows, e.startedAt));
  });

  // ───────────── Health ─────────────

  /** Provider health (never invented) plus what VYBE measures in the room itself. */
  app.get("/live/:id/health", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    const e = await moderated(req, req.params.id);
    const since5 = new Date(Date.now() - 5 * 60_000);
    const [viewersNow] = await db.select({ n: count() }).from(livePresence).where(and(eq(livePresence.eventId, e.id), gt(livePresence.seenAt, new Date(Date.now() - 30_000))));
    const [chat5] = await db.select({ n: count() }).from(liveMessages).where(and(eq(liveMessages.eventId, e.id), gte(liveMessages.createdAt, since5)));
    const [held5] = await db.select({ n: count() }).from(liveMessages).where(and(eq(liveMessages.eventId, e.id), eq(liveMessages.status, "removed"), gte(liveMessages.createdAt, since5)));
    const [lastCaption] = await db.select({ at: liveCaptions.at }).from(liveCaptions).where(eq(liveCaptions.eventId, e.id)).orderBy(desc(liveCaptions.at)).limit(1);
    return {
      status: e.status,
      provider: { name: services.live.name, mock: services.live.mock, ...(e.status === "live" && e.providerStreamId ? await services.live.health(e.providerStreamId) : { state: e.status === "live" ? "offline" : "not_live", bitrateKbps: null, framerate: null, issues: [], measuredAt: null }) },
      room: {
        viewersNow: viewersNow?.n ?? 0, peakViewers: e.peakViewers, chatLast5Min: chat5?.n ?? 0, removedLast5Min: held5?.n ?? 0,
        lastCaptionAt: lastCaption?.at ?? null, pins: e.pinnedProductIds.length, slowModeSeconds: e.slowModeSeconds,
      },
      checkedAt: new Date(),
    };
  });

  // ───────────── Product taps ─────────────

  app.post("/live/:id/products/:productId/tap", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["live"], params: z.object({ id: z.string().uuid(), productId: z.string().uuid() }), body: z.object({ viewerKey: z.string().min(8).max(64).optional() }).default({}) } }, async (req, reply) => {
    const e = await loadEvent(req.params.id);
    await viewGate(req, e);
    const replay = replayAvailable(e, new Date());
    if (!e.productIds.includes(req.params.productId) || (e.status !== "live" && !replay)) return reply.status(202).send({ ok: true });
    const key = req.user?.id ?? `anon:${req.body.viewerKey ?? hashIp(config.sessionSecret, req.ip)}`;
    await db.insert(liveProductTaps).values({ eventId: e.id, productId: req.params.productId, viewerKey: key, replay: e.status !== "live" }).onConflictDoNothing();
    return reply.status(202).send({ ok: true });
  });

  // ───────────── Replay ─────────────

  app.get("/live/:id/replay", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    await flag(req);
    const e = await loadEvent(req.params.id);
    const b = await viewGate(req, e);
    const mod = await isModerator(req, e);
    if (!replayAvailable(e, new Date())) throw notFound("Replay");
    const fallback = await fallbackPlayback(e.businessId);
    const prods = e.productIds.length ? (await loadProducts(db, e.productIds, req.user?.country ?? null)).filter((p) => p.status === "active" && p.policyStatus === "approved").map(publicProduct) : [];
    const pins = await db.select().from(livePinEvents).where(eq(livePinEvents.eventId, e.id)).orderBy(asc(livePinEvents.pinnedAt));
    const chat = await db.select({ m: liveMessages, name: userProfiles.displayName }).from(liveMessages).innerJoin(userProfiles, eq(userProfiles.userId, liveMessages.userId))
      .where(and(eq(liveMessages.eventId, e.id), eq(liveMessages.status, "visible"))).orderBy(asc(liveMessages.createdAt)).limit(500);
    const [captions] = await db.select({ n: count() }).from(liveCaptions).where(and(eq(liveCaptions.eventId, e.id), eq(liveCaptions.status, "visible")));
    return {
      replay: {
        id: e.id, title: e.title, description: e.description, broadcastLabel: LIVE_BROADCAST_LABEL[e.broadcastType as LiveBroadcastType] ?? "Live",
        business: { name: b.name, slug: b.slug, verified: b.verificationStatus === "verified" },
        startedAt: e.startedAt, endedAt: e.endedAt, durationSeconds: offsetSec(e.endedAt!, e.startedAt), ageRestricted: e.ageRestricted,
        playbackUrl: e.providerStreamId ? services.live.recordingUrl(e.providerStreamId, fallback) : null, simulated: services.live.mock,
        captionsUrl: (captions?.n ?? 0) > 0 ? `/api/v1/live/${e.id}/captions.vtt` : null,
        disclosures: disclosureLines(e.disclosures), products: prods, availableUntil: new Date(e.endedAt!.getTime() + LIVE_LIMITS.replayDays * 86_400_000),
        pins: pins.filter((p) => prods.some((x) => x.id === p.productId)).map((p) => ({ productId: p.productId, from: offsetSec(p.pinnedAt, e.startedAt), to: p.unpinnedAt ? offsetSec(p.unpinnedAt, e.startedAt) : null })),
        chat: chat.map(({ m, name }) => ({ id: m.id, body: m.body, author: name, at: offsetSec(m.createdAt, e.startedAt) })),
      },
      viewer: { isModerator: mod },
    };
  });

  app.patch("/live/:id/replay", { schema: { tags: ["live"], params: idParam, body: z.object({ enabled: z.boolean() }) } }, async (req) => {
    await flag(req);
    const e = await loadEvent(req.params.id);
    await requireBusinessAccess(db, req, e.businessId, "campaigns.manage");
    await db.update(liveEvents).set({ replayEnabled: req.body.enabled }).where(eq(liveEvents.id, e.id));
    await audit(db, req, { action: req.body.enabled ? "live.replay_enabled" : "live.replay_hidden", targetType: "live_event", targetId: e.id, businessId: e.businessId });
    return { replayEnabled: req.body.enabled };
  });

  // ───────────── After-event summary ─────────────

  app.get("/live/:id/summary", { schema: { tags: ["live"], params: idParam } }, async (req) => {
    await flag(req);
    const e = await loadEvent(req.params.id);
    await requireBusinessAccess(db, req, e.businessId, "analytics.view");
    const [unique] = await db.select({ n: count() }).from(livePresence).where(eq(livePresence.eventId, e.id));
    const msgs = await db.select({ status: liveMessages.status, n: count() }).from(liveMessages).where(eq(liveMessages.eventId, e.id)).groupBy(liveMessages.status);
    const [caps] = await db.select({ n: count() }).from(liveCaptions).where(and(eq(liveCaptions.eventId, e.id), eq(liveCaptions.status, "visible")));
    const taps = await db.select({ productId: liveProductTaps.productId, replay: liveProductTaps.replay, n: count() }).from(liveProductTaps).where(eq(liveProductTaps.eventId, e.id)).groupBy(liveProductTaps.productId, liveProductTaps.replay);
    const names = e.productIds.length ? await db.select({ id: products.id, title: products.title }).from(products).where(inArray(products.id, e.productIds)) : [];
    const pins = await db.select().from(livePinEvents).where(eq(livePinEvents.eventId, e.id)).orderBy(asc(livePinEvents.pinnedAt));
    return {
      event: { id: e.id, title: e.title, status: e.status, broadcastLabel: LIVE_BROADCAST_LABEL[e.broadcastType as LiveBroadcastType] ?? "Live", startedAt: e.startedAt, endedAt: e.endedAt, replayEnabled: e.replayEnabled, replayAvailable: replayAvailable(e, new Date()) },
      durationMinutes: e.startedAt && e.endedAt ? Math.round((e.endedAt.getTime() - e.startedAt.getTime()) / 60_000) : null,
      peakViewers: e.peakViewers,
      uniqueViewers: unique?.n ?? 0,
      chatMessages: msgs.reduce((a, m) => a + m.n, 0),
      removedMessages: msgs.find((m) => m.status === "removed")?.n ?? 0,
      captions: caps?.n ?? 0,
      products: e.productIds.map((id) => ({
        productId: id, title: names.find((n) => n.id === id)?.title ?? "Removed product",
        tapsLive: taps.find((t) => t.productId === id && !t.replay)?.n ?? 0, tapsReplay: taps.find((t) => t.productId === id && t.replay)?.n ?? 0,
        pinnedMinutes: Math.round(pins.filter((p) => p.productId === id).reduce((a, p) => a + ((p.unpinnedAt ?? e.endedAt ?? new Date()).getTime() - p.pinnedAt.getTime()), 0) / 60_000),
      })),
      note: "Viewers are counted from the room's heartbeats; product taps are unique people per product. Purchases happen on your store and aren't counted here.",
    };
  });

  void sql;
};
