/**
 * Web push: the browser subscribes with the server's public VAPID key, then notifications (see lib/notify) are also
 * delivered to that device. Without VAPID keys, push is unavailable and the client says so.
 */
import { pushSubscriptions } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { conflict } from "../lib/errors";
import { requireUser } from "../lib/session";
import type { ModulePlugin } from "./types";

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "Push endpoints are https"),
  keys: z.object({ p256dh: z.string().min(16).max(200), auth: z.string().min(8).max(100) }),
});
/** A person can have this many devices with notifications on. */
const MAX_DEVICES = 10;

export const pushRoutes: ModulePlugin = async (app, { db, services }) => {
  app.get("/push/config", { schema: { tags: ["push"] } }, async () => ({ available: services.push.available, publicKey: services.push.publicKey }));

  app.post("/push/subscriptions", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["push"], body: subscriptionSchema } }, async (req, reply) => {
    const user = requireUser(req);
    if (!services.push.available) throw conflict("Push notifications aren't set up on this server yet.");
    const { endpoint, keys } = req.body;
    const values = { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent: req.headers["user-agent"]?.slice(0, 300) ?? null };
    const existing = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    const [same] = await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    if (!same && existing.length >= MAX_DEVICES) throw conflict(`You can turn on notifications on up to ${MAX_DEVICES} devices. Turn them off on one you don't use.`);
    // The same browser re-subscribing (or a shared device switching accounts) moves the endpoint to this person.
    await db.insert(pushSubscriptions).values(values).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { ...values, createdAt: new Date() } });
    reply.code(201);
    return { ok: true };
  });

  app.delete("/push/subscriptions", { schema: { tags: ["push"], body: z.object({ endpoint: z.string().url().max(1000) }) } }, async (req) => {
    const user = requireUser(req);
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, req.body.endpoint), eq(pushSubscriptions.userId, user.id)));
    return { ok: true };
  });
};
