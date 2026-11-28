import { notifications } from "@vybe/db";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { notFound } from "../lib/errors";
import { requireUser } from "../lib/session";
import type { ModulePlugin } from "./types";

/** In-app notification centre. Every notification belongs to exactly one user. */
export const notificationRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/me/notifications", { schema: { tags: ["notifications"], querystring: z.object({ before: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }) } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select().from(notifications)
      .where(and(eq(notifications.userId, user.id), req.query.before ? lt(notifications.createdAt, new Date(req.query.before)) : undefined))
      .orderBy(desc(notifications.createdAt)).limit(req.query.limit + 1);
    const page = rows.slice(0, req.query.limit);
    return {
      data: page.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt })),
      nextBefore: rows.length > req.query.limit ? page[page.length - 1]!.createdAt.toISOString() : null,
    };
  });

  app.get("/me/notifications/unread-count", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
    return { count: r?.n ?? 0 };
  });

  app.post("/me/notifications/:id/read", { schema: { tags: ["notifications"], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const user = requireUser(req);
    const res = await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.id, req.params.id), eq(notifications.userId, user.id))).returning({ id: notifications.id });
    if (!res.length) throw notFound("Notification");
    return { ok: true };
  });

  app.post("/me/notifications/read-all", { schema: { tags: ["notifications"] } }, async (req) => {
    const user = requireUser(req);
    await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
    return { ok: true };
  });
};
