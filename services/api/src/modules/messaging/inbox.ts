import {
  businessBlocks, businessMembers, businessSubscriptions, businesses, conversations, messages, moderationCases, savedReplies, userProfiles,
  type Conversation,
} from "@vybe/db";
import {
  conversationUpdateSchema, INBOX_LIMITS, medianFirstResponseMinutes, messageSchema, REPORT_REASONS, savedReplySchema, startConversationSchema,
} from "@vybe/domain";
import { and, asc, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { notify } from "../../lib/notify";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../../lib/session";
import type { ModulePlugin } from "../types";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;

/**
 * Consumer ↔ business inbox. Businesses can't start conversations (no unsolicited mass DMs — use broadcasts);
 * they reply to conversations people open. Message contents are never written to audit logs.
 */
export const inboxRoutes: ModulePlugin = async (app, { db, services }) => {
  async function inboxTeam(businessId: string) {
    const rows = await db.select({ userId: businessMembers.userId, role: businessMembers.role }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.status, "active")));
    // Owners/admins/managers/support agents hold inbox.reply by default.
    return rows.filter((r) => ["owner", "admin", "manager", "support_agent"].includes(r.role)).map((r) => r.userId);
  }

  /** Resolve which side the requester is on. Non-participants get 404. */
  async function access(req: AnyRequest, id: string): Promise<{ c: Conversation; side: "user" | "business"; userId: string }> {
    const user = requireUser(req);
    const [c] = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
    if (!c) throw notFound("Conversation");
    if (c.userId === user.id) return { c, side: "user", userId: user.id };
    await requireBusinessAccess(db, req, c.businessId, "inbox.reply").catch((e) => { if ((e as { statusCode?: number }).statusCode === 403) throw e; throw notFound("Conversation"); });
    return { c, side: "business", userId: user.id };
  }

  async function blockedBetween(userId: string, businessId: string) {
    return db.select().from(businessBlocks).where(and(eq(businessBlocks.userId, userId), eq(businessBlocks.businessId, businessId)));
  }

  async function addMessage(c: Conversation, side: "user" | "business", senderId: string, body: string, now = new Date()) {
    const verdict = await services.moderation.reviewText(body);
    if (verdict.status === "rejected") throw invalid("This message goes against our community guidelines.");
    const held = verdict.status === "flagged";
    // Did the recipient already have unread messages from this sender? Then they've been notified once already.
    const [prior] = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, c.id), eq(messages.status, "visible"))).limit(1);
    const recipientHasUnread = !!prior && c.lastMessageSide === side &&
      (side === "user" ? !c.businessLastReadAt || c.businessLastReadAt < c.lastMessageAt : !c.userLastReadAt || c.userLastReadAt < c.lastMessageAt);
    const [m] = await db.insert(messages).values({ conversationId: c.id, senderUserId: senderId, side, body, status: held ? "held" : "visible", createdAt: now }).returning();
    if (held) {
      await db.insert(moderationCases).values({ targetType: "message", targetId: m!.id, source: "automated", reason: verdict.reason ?? "flagged" });
      return { message: m!, held };
    }
    const patch: Partial<typeof conversations.$inferInsert> = { lastMessageAt: now, lastMessageSide: side };
    if (side === "user") {
      patch.unansweredUserMessages = sql`${conversations.unansweredUserMessages} + 1` as unknown as number;
      patch.userLastReadAt = now;
      if (c.status === "closed") patch.status = c.firstResponseAt ? "open" : "request";
    } else {
      patch.unansweredUserMessages = 0;
      patch.businessLastReadAt = now;
      if (c.status === "request" || c.status === "closed") patch.status = "open";
      if (!c.firstResponseAt) patch.firstResponseAt = now;
    }
    await db.update(conversations).set(patch).where(eq(conversations.id, c.id));
    // Notify the other side only when they'd otherwise have nothing unread (avoids a notification per message).
    const [biz] = await db.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, c.businessId));
    if (side === "business") {
      if (!recipientHasUnread) await notify(db, [c.userId], { type: "message.reply", title: `${biz!.name} replied`, body: body.slice(0, 140), link: `/inbox/${c.id}`, dedupeKey: `msg:${m!.id}` });
    } else {
      const [p] = await db.select({ name: userProfiles.displayName }).from(userProfiles).where(eq(userProfiles.userId, senderId));
      if (!recipientHasUnread) {
        const team = c.assignedTo ? [c.assignedTo] : await inboxTeam(c.businessId);
        await notify(db, team, { type: "inbox.message", title: `New message from ${p?.name ?? "a customer"}`, body: body.slice(0, 140), link: `/studio/${c.businessId}/inbox?c=${c.id}`, dedupeKey: `msg:${m!.id}` });
      }
    }
    return { message: m!, held };
  }

  const view = (m: typeof messages.$inferSelect, viewerId: string) => ({ id: m.id, side: m.side, body: m.body, status: m.status, createdAt: m.createdAt, isYours: m.senderUserId === viewerId });

  // ───────────── Consumer ─────────────

  app.post("/businesses/:id/conversations", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["inbox"], params: idParam, body: startConversationSchema } }, async (req, reply) => {
    const user = requireUser(req);
    if (user.status !== "active") throw forbidden("Your account can't send messages right now.");
    const [b] = await db.select().from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b || b.status !== "active") throw notFound("Business");
    const [member] = await db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, b.id), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active"))).limit(1);
    if (member) throw invalid("You're on this business's team — use the Studio inbox.");
    const blocks = await blockedBetween(user.id, b.id);
    if (blocks.some((x) => x.blockedBy === "user")) throw conflict("You blocked this business. Unblock it in notification settings to message them.");
    if (blocks.some((x) => x.blockedBy === "business")) throw forbidden("This business isn't accepting messages from you.");

    let [c] = await db.select().from(conversations).where(and(eq(conversations.businessId, b.id), eq(conversations.userId, user.id))).limit(1);
    if (!c) {
      const [recent] = await db.select({ n: sql<number>`count(*)::int` }).from(conversations).where(and(eq(conversations.userId, user.id), gt(conversations.createdAt, new Date(Date.now() - DAY))));
      if ((recent?.n ?? 0) >= INBOX_LIMITS.newConversationsPerDay) throw conflict(`You can start ${INBOX_LIMITS.newConversationsPerDay} new conversations a day.`);
      [c] = await db.insert(conversations).values({ businessId: b.id, userId: user.id, subject: req.body.subject ?? null, status: "request" }).onConflictDoNothing().returning();
      if (!c) [c] = await db.select().from(conversations).where(and(eq(conversations.businessId, b.id), eq(conversations.userId, user.id))).limit(1);
    } else if (c.status === "blocked") throw forbidden("This business isn't accepting messages from you.");
    else if (c.unansweredUserMessages >= INBOX_LIMITS.maxUnansweredUserMessages) throw conflict("Wait for the business to reply before sending more messages.");
    const r = await addMessage(c!, "user", user.id, req.body.body);
    return reply.status(201).send({ conversationId: c!.id, held: r.held });
  });

  app.get("/me/conversations", { schema: { tags: ["inbox"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ c: conversations, b: businesses }).from(conversations).innerJoin(businesses, eq(businesses.id, conversations.businessId))
      .where(eq(conversations.userId, user.id)).orderBy(desc(conversations.lastMessageAt)).limit(100);
    const last = rows.length ? await lastMessages(rows.map((r) => r.c.id), user.id) : new Map();
    return {
      data: rows.map(({ c, b }) => ({
        id: c.id, status: c.status, subject: c.subject, lastMessageAt: c.lastMessageAt,
        unread: c.lastMessageSide === "business" && (!c.userLastReadAt || c.userLastReadAt < c.lastMessageAt),
        business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: b.verificationStatus === "verified" },
        preview: last.get(c.id) ?? null,
      })),
    };
  });

  async function lastMessages(ids: string[], viewerId: string) {
    const rows = await db.select().from(messages).where(and(inArray(messages.conversationId, ids), sql`(${messages.status} = 'visible' or ${messages.senderUserId} = ${viewerId})`)).orderBy(desc(messages.createdAt));
    const map = new Map<string, { body: string; side: string; at: Date }>();
    for (const m of rows) if (!map.has(m.conversationId)) map.set(m.conversationId, { body: m.body.slice(0, 120), side: m.side, at: m.createdAt });
    return map;
  }

  // ───────────── Shared ─────────────

  app.get("/conversations/:id", { schema: { tags: ["inbox"], params: idParam } }, async (req) => {
    const { c, side, userId } = await access(req, req.params.id);
    const rows = await db.select().from(messages).where(and(eq(messages.conversationId, c.id), sql`(${messages.status} = 'visible' or ${messages.senderUserId} = ${userId})`)).orderBy(asc(messages.createdAt)).limit(500);
    const now = new Date();
    await db.update(conversations).set(side === "user" ? { userLastReadAt: now } : { businessLastReadAt: now }).where(eq(conversations.id, c.id));
    const [b] = await db.select().from(businesses).where(eq(businesses.id, c.businessId));
    const [p] = await db.select({ displayName: userProfiles.displayName, handle: userProfiles.handle }).from(userProfiles).where(eq(userProfiles.userId, c.userId));
    const blocks = await blockedBetween(c.userId, c.businessId);
    return {
      conversation: {
        id: c.id, status: c.status, subject: c.subject, labels: c.labels, assignedTo: c.assignedTo, escalatedAt: c.escalatedAt, firstResponseAt: c.firstResponseAt, createdAt: c.createdAt,
        business: { id: b!.id, name: b!.name, slug: b!.slug, logoUrl: b!.logoUrl },
        customer: side === "business" ? p ?? null : null,
        youBlocked: side === "user" ? blocks.some((x) => x.blockedBy === "user") : c.status === "blocked",
        canSend: c.status !== "blocked" && !blocks.length && (side === "business" || c.unansweredUserMessages < INBOX_LIMITS.maxUnansweredUserMessages),
        waitingForReply: side === "user" && c.unansweredUserMessages >= INBOX_LIMITS.maxUnansweredUserMessages,
      },
      side,
      messages: rows.map((m) => view(m, userId)),
    };
  });

  app.post("/conversations/:id/messages", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["inbox"], params: idParam, body: messageSchema } }, async (req, reply) => {
    const { c, side, userId } = await access(req, req.params.id);
    if (c.status === "blocked") throw forbidden("This conversation is blocked.");
    if ((await blockedBetween(c.userId, c.businessId)).length) throw forbidden("This conversation is blocked.");
    if (side === "user" && c.unansweredUserMessages >= INBOX_LIMITS.maxUnansweredUserMessages) throw conflict("Wait for the business to reply before sending more messages.");
    const r = await addMessage(c, side, userId, req.body.body);
    return reply.status(201).send({ message: view(r.message, userId), held: r.held });
  });

  /** Block: the person blocks the business (also unsubscribes), or the business blocks the person. */
  app.post("/conversations/:id/block", { schema: { tags: ["inbox"], params: idParam } }, async (req) => {
    const { c, side } = await access(req, req.params.id);
    await db.insert(businessBlocks).values({ userId: c.userId, businessId: c.businessId, blockedBy: side }).onConflictDoNothing();
    if (side === "user") {
      await db.insert(businessSubscriptions).values({ userId: c.userId, businessId: c.businessId, status: "unsubscribed", source: "block" })
        .onConflictDoUpdate({ target: [businessSubscriptions.userId, businessSubscriptions.businessId], set: { status: "unsubscribed", source: "block", updatedAt: new Date() } });
    } else {
      await db.update(conversations).set({ status: "blocked" }).where(eq(conversations.id, c.id));
      await audit(db, req, { action: "inbox.customer_blocked", targetType: "conversation", targetId: c.id, businessId: c.businessId });
    }
    return { ok: true };
  });

  app.post("/conversations/:id/unblock", { schema: { tags: ["inbox"], params: idParam } }, async (req) => {
    const { c, side } = await access(req, req.params.id);
    await db.delete(businessBlocks).where(and(eq(businessBlocks.userId, c.userId), eq(businessBlocks.businessId, c.businessId), eq(businessBlocks.blockedBy, side)));
    if (side === "business") {
      await db.update(conversations).set({ status: "open" }).where(eq(conversations.id, c.id));
      await audit(db, req, { action: "inbox.customer_unblocked", targetType: "conversation", targetId: c.id, businessId: c.businessId });
    }
    return { ok: true };
  });

  app.post("/conversations/:id/report", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["inbox"], params: idParam, body: z.object({ reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000).optional() }) } }, async (req) => {
    const { c, userId } = await access(req, req.params.id);
    await db.insert(moderationCases).values({ targetType: "conversation", targetId: c.id, reporterId: userId, reason: req.body.reason, details: req.body.details }).onConflictDoNothing();
    return { received: true };
  });

  // ───────────── Business inbox ─────────────

  app.get("/businesses/:id/inbox", { schema: { tags: ["inbox"], params: idParam, querystring: z.object({ view: z.enum(["requests", "open", "mine", "escalated", "closed", "blocked"]).default("open") }) } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "inbox.reply");
    const me = req.user!.id;
    const base = eq(conversations.businessId, access.businessId);
    const where = {
      requests: and(base, eq(conversations.status, "request")),
      open: and(base, eq(conversations.status, "open")),
      mine: and(base, eq(conversations.assignedTo, me), inArray(conversations.status, ["request", "open"])),
      escalated: and(base, isNotNull(conversations.escalatedAt), inArray(conversations.status, ["request", "open"])),
      closed: and(base, eq(conversations.status, "closed")),
      blocked: and(base, eq(conversations.status, "blocked")),
    }[req.query.view];
    const rows = await db.select({ c: conversations, p: userProfiles }).from(conversations).innerJoin(userProfiles, eq(userProfiles.userId, conversations.userId))
      .where(where).orderBy(desc(conversations.lastMessageAt)).limit(200);
    const all = await db.select({ status: conversations.status, assignedTo: conversations.assignedTo, escalatedAt: conversations.escalatedAt, createdAt: conversations.createdAt, firstResponseAt: conversations.firstResponseAt })
      .from(conversations).where(base);
    const active = all.filter((x) => x.status === "request" || x.status === "open");
    const last = rows.length ? await lastMessages(rows.map((r) => r.c.id), me) : new Map();
    const since = Date.now() - 30 * DAY;
    const samples = all.filter((x) => x.firstResponseAt && x.createdAt.getTime() > since).map((x) => (x.firstResponseAt!.getTime() - x.createdAt.getTime()) / 60_000);
    const team = await db.select({ userId: businessMembers.userId, role: businessMembers.role, name: userProfiles.displayName }).from(businessMembers)
      .innerJoin(userProfiles, eq(userProfiles.userId, businessMembers.userId)).where(and(eq(businessMembers.businessId, access.businessId), eq(businessMembers.status, "active")));
    return {
      counts: {
        requests: all.filter((x) => x.status === "request").length, open: all.filter((x) => x.status === "open").length,
        mine: active.filter((x) => x.assignedTo === me).length, escalated: active.filter((x) => x.escalatedAt).length,
        closed: all.filter((x) => x.status === "closed").length, blocked: all.filter((x) => x.status === "blocked").length,
      },
      metrics: { medianFirstResponseMinutes: medianFirstResponseMinutes(samples), answered30d: samples.length, awaitingReply: rows.length ? active.filter((x) => !x.firstResponseAt).length : active.filter((x) => !x.firstResponseAt).length },
      team: team.filter((t) => ["owner", "admin", "manager", "support_agent"].includes(t.role)).map((t) => ({ userId: t.userId, name: t.name })),
      data: rows.map(({ c, p }) => ({
        id: c.id, status: c.status, subject: c.subject, labels: c.labels, assignedTo: c.assignedTo, escalated: !!c.escalatedAt, lastMessageAt: c.lastMessageAt,
        unread: c.lastMessageSide === "user" && (!c.businessLastReadAt || c.businessLastReadAt < c.lastMessageAt),
        customer: { displayName: p.displayName, handle: p.handle }, preview: last.get(c.id) ?? null,
      })),
    };
  });

  app.patch("/conversations/:id", { schema: { tags: ["inbox"], params: idParam, body: conversationUpdateSchema } }, async (req) => {
    const { c, side } = await access(req, req.params.id);
    if (side !== "business") throw notFound("Conversation");
    if (c.status === "blocked" && req.body.status) throw conflict("Unblock the customer first.");
    if (req.body.assignedTo) {
      const [m] = await db.select().from(businessMembers).where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.userId, req.body.assignedTo), eq(businessMembers.status, "active"))).limit(1);
      if (!m || !["owner", "admin", "manager", "support_agent"].includes(m.role)) throw invalid("Assign to a teammate who handles the inbox.");
    }
    const patch: Partial<typeof conversations.$inferInsert> = {};
    if (req.body.status) patch.status = req.body.status === "open" ? (c.firstResponseAt ? "open" : "request") : "closed";
    if (req.body.assignedTo !== undefined) patch.assignedTo = req.body.assignedTo;
    if (req.body.labels) patch.labels = [...new Set(req.body.labels.map((l) => l.toLowerCase()))];
    const [u] = await db.update(conversations).set(patch).where(eq(conversations.id, c.id)).returning();
    if (req.body.assignedTo && req.body.assignedTo !== req.user!.id) {
      await notify(db, [req.body.assignedTo], { type: "inbox.assigned", title: "A conversation was assigned to you", link: `/studio/${c.businessId}/inbox?c=${c.id}`, dedupeKey: `assigned:${c.id}:${Date.now()}` });
    }
    return { conversation: { id: u!.id, status: u!.status, assignedTo: u!.assignedTo, labels: u!.labels } };
  });

  /** Escalate to owners/admins (e.g. refunds, legal threats, safety concerns). */
  app.post("/conversations/:id/escalate", { schema: { tags: ["inbox"], params: idParam, body: z.object({ note: z.string().trim().min(5).max(500) }) } }, async (req) => {
    const { c, side } = await access(req, req.params.id);
    if (side !== "business") throw notFound("Conversation");
    const now = new Date();
    await db.update(conversations).set({ escalatedAt: now, labels: [...new Set([...c.labels, "escalated"])] }).where(eq(conversations.id, c.id));
    const leads = await db.select({ userId: businessMembers.userId }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, c.businessId), eq(businessMembers.status, "active"), inArray(businessMembers.role, ["owner", "admin"])));
    await notify(db, leads.map((l) => l.userId).filter((id) => id !== req.user!.id), { type: "inbox.escalated", title: "A conversation was escalated", body: req.body.note, link: `/studio/${c.businessId}/inbox?c=${c.id}`, dedupeKey: `escalated:${c.id}:${now.getTime()}` });
    await audit(db, req, { action: "inbox.escalated", targetType: "conversation", targetId: c.id, businessId: c.businessId });
    return { ok: true };
  });

  // ───────────── Saved replies ─────────────

  app.get("/businesses/:id/saved-replies", { schema: { tags: ["inbox"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "inbox.reply");
    return { data: await db.select().from(savedReplies).where(eq(savedReplies.businessId, access.businessId)).orderBy(asc(savedReplies.title)) };
  });
  app.post("/businesses/:id/saved-replies", { schema: { tags: ["inbox"], params: idParam, body: savedReplySchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "inbox.reply");
    const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(savedReplies).where(eq(savedReplies.businessId, access.businessId));
    if ((n?.n ?? 0) >= 50) throw conflict("You can keep up to 50 saved replies.");
    const [r] = await db.insert(savedReplies).values({ businessId: access.businessId, title: req.body.title, body: req.body.body, createdBy: req.user!.id }).returning();
    return reply.status(201).send({ reply: r });
  });
  app.delete("/saved-replies/:id", { schema: { tags: ["inbox"], params: idParam } }, async (req, reply) => {
    const [r] = await db.select().from(savedReplies).where(eq(savedReplies.id, req.params.id)).limit(1);
    if (!r) throw notFound("Saved reply");
    await requireBusinessAccess(db, req, r.businessId, "inbox.reply");
    await db.delete(savedReplies).where(eq(savedReplies.id, r.id));
    return reply.status(204).send();
  });
};
