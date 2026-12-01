/**
 * Web push: devices subscribe, notifications are pushed through the job queue (following in-app settings),
 * devices that unsubscribed are forgotten, and without VAPID keys push is reported unavailable.
 */
import { notificationDeliveries, pushSubscriptions } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runJobs } from "../src/lib/jobs";
import { notify } from "../src/lib/notify";
import { buildJobHandlers } from "../src/modules/messaging/jobs";
import { MemoryPushProvider } from "../src/push/provider";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
let bare: TestCtx;
const push = new MemoryPushProvider();
const c: Record<string, { cookie: string; id: string }> = {};
type Method = "GET" | "POST" | "DELETE";
const req = (t: TestCtx, method: Method, url: string, cookie?: string, payload?: object) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, payload });
const sub = (n: number) => ({ endpoint: `https://push.example.com/send/device-${n}`, keys: { p256dh: `BKey${"x".repeat(80)}${n}`, auth: `auth-secret-${n}` } });
// Midday UTC: outside the default quiet hours (22:00–08:00), so pushes aren't held back whatever time the tests run.
const NOON = new Date(Date.UTC(2026, 0, 15, 12));
const run = () => runJobs(ctx.handle.db, buildJobHandlers(ctx.handle.db, ctx.config, ctx.services), { now: NOON });

beforeAll(async () => {
  ctx = await setup({ push });
  bare = await setup();
  for (const [k, e] of Object.entries({ ben: "ben@example.com", maya: "maya@example.com" })) {
    const l = await login(ctx.app, e);
    const me = (await req(ctx, "GET", "/me", l.cookie)).json().user;
    c[k] = { cookie: l.cookie, id: me.id };
  }
});
afterAll(async () => { await ctx.close(); await bare.close(); });

describe("web push", () => {
  it("is reported unavailable without VAPID keys, and refuses subscriptions", async () => {
    expect((await req(bare, "GET", "/push/config")).json()).toEqual({ available: false, publicKey: null });
    const l = await login(bare.app, "ben@example.com");
    expect((await req(bare, "POST", "/push/subscriptions", l.cookie, sub(1))).statusCode).toBe(409);
  });

  it("subscribes signed-in people only, with valid https endpoints", async () => {
    expect((await req(ctx, "GET", "/push/config")).json()).toMatchObject({ available: true, publicKey: push.publicKey });
    expect((await req(ctx, "POST", "/push/subscriptions", undefined, sub(1))).statusCode).toBe(401);
    expect((await req(ctx, "POST", "/push/subscriptions", c.ben!.cookie, { ...sub(1), endpoint: "http://insecure.example.com/x" })).statusCode).toBe(400);
    expect((await req(ctx, "POST", "/push/subscriptions", c.ben!.cookie, sub(1))).statusCode).toBe(201);
    expect((await req(ctx, "POST", "/push/subscriptions", c.ben!.cookie, sub(2))).statusCode).toBe(201);
  });

  it("pushes notifications to every device, and forgets devices that unsubscribed", async () => {
    push.gone.add(sub(2).endpoint);
    await notify(ctx.handle.db, [c.ben!.id], { type: "comment.reply", title: "Maya replied to you", body: "Love this!", link: "/v/abc", dedupeKey: "push-test-1", now: NOON });
    await run();
    expect(push.sent.map((s) => s.target.endpoint)).toEqual([sub(1).endpoint]);
    expect(push.sent[0]!.message).toMatchObject({ title: "Maya replied to you", url: "/v/abc" });
    const left = await ctx.handle.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, c.ben!.id));
    expect(left.map((s) => s.endpoint)).toEqual([sub(1).endpoint]);
    const [d] = await ctx.handle.db.select().from(notificationDeliveries).where(and(eq(notificationDeliveries.userId, c.ben!.id), eq(notificationDeliveries.channel, "push")));
    expect(d?.status).toBe("sent");
  });

  it("doesn't push to people without devices, and unsubscribing stops pushes", async () => {
    push.sent = [];
    await notify(ctx.handle.db, [c.maya!.id], { type: "comment.reply", title: "Hi", dedupeKey: "push-test-2", now: NOON });
    expect((await req(ctx, "DELETE", "/push/subscriptions", c.ben!.cookie, { endpoint: sub(1).endpoint })).statusCode).toBe(200);
    await notify(ctx.handle.db, [c.ben!.id], { type: "comment.reply", title: "Again", dedupeKey: "push-test-3", now: NOON });
    await run();
    expect(push.sent).toEqual([]);
  });

  it("moves a shared device's subscription to whoever turned it on last", async () => {
    await req(ctx, "POST", "/push/subscriptions", c.ben!.cookie, sub(5));
    await req(ctx, "POST", "/push/subscriptions", c.maya!.cookie, sub(5));
    const rows = await ctx.handle.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, sub(5).endpoint));
    expect(rows.map((r) => r.userId)).toEqual([c.maya!.id]);
  });
});
