/**
 * Milestone 6 — notifications & preferences, delivery logs, job queue, broadcasts, inbox and account emails.
 */
import {
  broadcasts, businesses, conversations, emailTokens, jobs, moderationCases, notificationDeliveries, notifications, users,
} from "@vybe/db";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MemoryEmailProvider } from "../src/email/provider";
import { runJobs } from "../src/lib/jobs";
import { notify } from "../src/lib/notify";
import { unsubscribeToken } from "../src/lib/unsubscribe";
import { buildJobHandlers } from "../src/modules/messaging/jobs";
import { cookieFrom, login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
let mail: MemoryEmailProvider;
const c = {} as Record<"layla" | "omar" | "jake" | "noor" | "ben" | "chloe" | "felix" | "maya" | "tom" | "sofia" | "arjun" | "ayesha", string>;
const ids = {} as Record<keyof typeof c, string>;
let saffronId: string, northwindId: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object, headers: Record<string, string> = {}) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: { ...(cookie ? { cookie } : {}), ...headers }, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;
const run = (now = new Date()) => runJobs(db(), buildJobHandlers(db(), ctx.config, ctx.services), { now });
const later = (h: number) => new Date(Date.now() + h * 3_600_000);

beforeAll(async () => {
  ctx = await setup();
  mail = ctx.services.email as MemoryEmailProvider;
  const emails = {
    layla: "layla@saffronandsalt.example", omar: "omar@saffronandsalt.example", jake: "jake@northwindoutdoor.example", noor: "noor@example.com",
    ben: "ben@example.com", chloe: "chloe@example.com", felix: "felix@example.com", maya: "maya@example.com", tom: "tom@example.com",
    sofia: "sofia@example.com", arjun: "arjun@example.com", ayesha: "ayesha@example.com",
  };
  for (const [k, email] of Object.entries(emails)) {
    const r = await login(ctx.app, email);
    c[k as keyof typeof c] = r.cookie;
    ids[k as keyof typeof c] = r.me.id;
  }
  const bs = await db().select().from(businesses);
  saffronId = bs.find((b) => b.slug === "saffron-and-salt")!.id;
  northwindId = bs.find((b) => b.slug === "northwind-outdoor")!.id;
});
afterAll(async () => { await ctx.close(); });

describe("preferences & preference-aware delivery", () => {
  it("returns defaults and refuses to switch off security notices", async () => {
    const g = (await req("GET", "/me/notification-preferences", c.felix)).json();
    expect(g.preferences.channels.security).toEqual({ in_app: true, email: true });
    expect(g.channels.find((x: { key: string }) => x.key === "push").available).toBe(false);
    const p = await req("PATCH", "/me/notification-preferences", c.felix, { channels: { security: { email: false }, social: { in_app: false }, rewards: { email: true } } });
    expect(p.statusCode).toBe(200);
    expect(p.json().preferences.channels.security.email).toBe(true);
    expect(p.json().preferences.channels.social.in_app).toBe(false);
    expect((await req("PATCH", "/me/notification-preferences", c.felix, { quietHours: { enabled: true, start: "25:00", end: "07:00", timezone: "UTC" } })).statusCode).toBe(400);
    expect((await req("PATCH", "/me/notification-preferences", c.felix, { quietHours: { enabled: true, start: "22:00", end: "07:00", timezone: "Mars/Olympus" } })).statusCode).toBe(400);
  });

  it("hides categories turned off in-app and logs the suppression", async () => {
    await notify(db(), [ids.felix], { type: "social.reply", title: "Someone replied", dedupeKey: "t-social-1" });
    const [n] = await db().select().from(notifications).where(and(eq(notifications.userId, ids.felix), eq(notifications.dedupeKey, "t-social-1")));
    expect(n!.inAppVisible).toBe(false);
    const list = (await req("GET", "/me/notifications", c.felix)).json().data;
    expect(list.some((x: { id: string }) => x.id === n!.id)).toBe(false);
    const ds = await db().select().from(notificationDeliveries).where(eq(notificationDeliveries.notificationId, n!.id));
    expect(ds.find((d) => d.channel === "in_app")).toMatchObject({ status: "suppressed", reason: "preference_off" });
    expect(ds.find((d) => d.channel === "email")).toMatchObject({ status: "suppressed", reason: "preference_off" });
  });

  it("emails through the job queue, idempotently", async () => {
    await req("PATCH", "/me/notification-preferences", c.felix, { quietHours: { enabled: false, start: "22:00", end: "07:00", timezone: "UTC" } });
    const before = mail.sent.length;
    await notify(db(), [ids.felix], { type: "prize.shipped", title: "Your prize shipped", body: "Tracking 123", link: "/me/rewards", dedupeKey: "t-ship-1" });
    await notify(db(), [ids.felix], { type: "prize.shipped", title: "Your prize shipped", body: "Tracking 123", link: "/me/rewards", dedupeKey: "t-ship-1" }); // duplicate event
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, ids.felix), eq(notifications.dedupeKey, "t-ship-1")))).toHaveLength(1);
    await run();
    await run(); // duplicate worker tick
    expect(mail.sent.length - before).toBe(1);
    expect(mail.sent[0]).toMatchObject({ to: "felix@example.com", subject: "Your prize shipped" });
    expect(mail.sent[0]!.text).toContain("/me/rewards");
    const [n] = await db().select().from(notifications).where(eq(notifications.dedupeKey, "t-ship-1"));
    const [d] = await db().select().from(notificationDeliveries).where(and(eq(notificationDeliveries.notificationId, n!.id), eq(notificationDeliveries.channel, "email")));
    expect(d).toMatchObject({ status: "sent" });
    expect(d!.providerMessageId).toMatch(/^mock-/);
  });

  it("holds email until quiet hours end, except security notices", async () => {
    await req("PATCH", "/me/notification-preferences", c.felix, { quietHours: { enabled: true, start: "00:00", end: "23:59", timezone: "UTC" } });
    const before = mail.sent.length;
    await notify(db(), [ids.felix], { type: "prize.delivered", title: "Delivered", dedupeKey: "t-quiet-1" });
    await notify(db(), [ids.felix], { type: "security.new_login", title: "New sign-in", dedupeKey: "t-sec-1" });
    await run();
    expect(mail.sent.length - before).toBe(1); // only the security notice
    expect(mail.sent[0]!.subject).toBe("New sign-in");
    const [n] = await db().select().from(notifications).where(eq(notifications.dedupeKey, "t-quiet-1"));
    const [d] = await db().select().from(notificationDeliveries).where(and(eq(notificationDeliveries.notificationId, n!.id), eq(notificationDeliveries.channel, "email")));
    expect(d).toMatchObject({ status: "queued", reason: "quiet_hours" });
    await run(later(25));
    expect(mail.sent[0]!.subject).toBe("Delivered");
    await req("PATCH", "/me/notification-preferences", c.felix, { quietHours: { enabled: false, start: "22:00", end: "07:00", timezone: "UTC" } });
  });

  it("doesn't email unverified addresses (except security)", async () => {
    await db().update(users).set({ emailVerifiedAt: null }).where(eq(users.id, ids.felix));
    await notify(db(), [ids.felix], { type: "prize.claim_reminder", title: "Reminder", dedupeKey: "t-unv-1" });
    const [n] = await db().select().from(notifications).where(eq(notifications.dedupeKey, "t-unv-1"));
    const [d] = await db().select().from(notificationDeliveries).where(and(eq(notificationDeliveries.notificationId, n!.id), eq(notificationDeliveries.channel, "email")));
    expect(d).toMatchObject({ status: "suppressed", reason: "email_unverified" });
    await db().update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, ids.felix));
  });

  it("retries failed sends with backoff and records permanent failures", async () => {
    mail.failNext = 1;
    await notify(db(), [ids.felix], { type: "prize.delivered", title: "Retry me", dedupeKey: "t-retry-1" });
    expect((await run()).retried).toBe(1);
    const [job] = await db().select().from(jobs).where(eq(jobs.type, "email.notification")).orderBy(jobs.updatedAt).then((r) => r.filter((j) => j.lastError));
    expect(job!.runAt.getTime()).toBeGreaterThan(Date.now());
    await run(later(1));
    expect(mail.sent[0]!.subject).toBe("Retry me");

    mail.failNext = 99;
    await notify(db(), [ids.felix], { type: "prize.delivered", title: "Never arrives", dedupeKey: "t-dead-1" });
    for (let h = 0; h <= 24; h += 6) await run(later(h));
    mail.failNext = 0;
    const [n] = await db().select().from(notifications).where(eq(notifications.dedupeKey, "t-dead-1"));
    const [d] = await db().select().from(notificationDeliveries).where(and(eq(notificationDeliveries.notificationId, n!.id), eq(notificationDeliveries.channel, "email")));
    expect(d).toMatchObject({ status: "failed" });
    expect((await db().select().from(jobs).where(eq(jobs.status, "dead"))).length).toBeGreaterThanOrEqual(1);
  });
});

describe("broadcasts", () => {
  const sub = (k: keyof typeof c, biz: string, subscribed = true) => req("PUT", `/businesses/${biz}/subscription`, c[k], { subscribed });
  const draft = (over: Record<string, unknown> = {}) => ({ type: "new_product", title: "Winter shell restock", body: "Our 3L shell is back in every size.", link: "/b/northwind-outdoor", audience: { kind: "subscribers" }, ...over });
  let b1: string;

  beforeAll(async () => {
    for (const k of ["ben", "chloe", "felix", "maya", "tom", "noor"] as const) await sub(k, northwindId);
    await req("PATCH", "/me/notification-preferences", c.chloe, { maxAnnouncementsPerWeek: 1 });
    await req("PATCH", "/me/notification-preferences", c.ben, { channels: { announcements: { email: true } }, quietHours: { enabled: false, start: "22:00", end: "07:00", timezone: "UTC" } });
  });

  it("needs the broadcast permission and stays tenant-scoped", async () => {
    expect((await req("POST", `/businesses/${saffronId}/broadcasts/estimate`, c.omar, draft())).statusCode).toBe(403); // content editor
    expect((await req("POST", `/businesses/${northwindId}/broadcasts/estimate`, c.layla, draft())).statusCode).toBe(404); // other business
  });

  it("shows the audience estimate, suppression list and limits before sending — counts only", async () => {
    const e = (await req("POST", `/businesses/${northwindId}/broadcasts/estimate`, c.jake, draft())).json();
    expect(e.consentBasis).toBe("marketing_opt_in");
    expect(e.eligible).toBeGreaterThanOrEqual(5);
    const reasons = Object.fromEntries(e.suppressed.map((s: { reason: string; count: number }) => [s.reason, s.count]));
    expect(reasons.under_age).toBeGreaterThanOrEqual(1); // tom (15)
    expect(e.limits).toMatchObject({ perBusinessPerDay: 1, perBusinessPerWeek: 3, perRecipientPerBusinessPerWeek: 2 });
    expect(JSON.stringify(e)).not.toContain(ids.ben); // no individual follower data
    const unsafe = await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft({ body: "Join our crypto giveaway for instant prizes!" }));
    expect(unsafe.statusCode).toBe(400);
  });

  it("delivers only to consenting adults, honours opt-outs made after scheduling, and logs channels", async () => {
    const r = await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft());
    expect(r.statusCode).toBe(201);
    b1 = r.json().broadcast.id;
    await sub("maya", northwindId, false); // opts out before it goes out
    const before = mail.sent.length;
    await run(); // fan-out job
    await run(); // the email jobs it queued
    const got = await db().select().from(notifications).where(eq(notifications.broadcastId, b1));
    const who = new Set(got.map((n) => n.userId));
    expect(who.has(ids.ben)).toBe(true);
    expect(who.has(ids.tom)).toBe(false); // minor
    expect(who.has(ids.maya)).toBe(false); // unsubscribed after scheduling
    expect(who.has(ids.jake)).toBe(false);
    // Email only where the person opted in to update emails AND gave marketing consent (seed: ben yes).
    const benMail = mail.sent.slice(0, mail.sent.length - before).find((m) => m.to === "ben@example.com");
    expect(benMail?.headers?.["List-Unsubscribe"]).toContain("/api/v1/unsubscribe/one-click?token=");
    expect(benMail?.text).toContain("/unsubscribe?token=");
    const [b] = await db().select().from(broadcasts).where(eq(broadcasts.id, b1));
    expect(b).toMatchObject({ status: "sent" });
    expect(b!.deliveredCount).toBe(got.length);
    expect((b!.suppressed as Record<string, number>).unsubscribed).toBeGreaterThanOrEqual(1);
    const [audit] = await db().select().from(jobs).where(eq(jobs.dedupeKey, `broadcast:${b1}`));
    expect(audit!.status).toBe("done");
  });

  it("enforces business send limits and per-recipient frequency caps", async () => {
    expect((await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft({ title: "Another one today" }))).statusCode).toBe(409);
    const b2 = (await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft({ title: "Camp kit is back", scheduledAt: later(25).toISOString() }))).json().broadcast.id;
    const b3 = (await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft({ title: "Last call", scheduledAt: later(50).toISOString() }))).json().broadcast.id;
    expect((await req("POST", `/businesses/${northwindId}/broadcasts`, c.jake, draft({ title: "Too many", scheduledAt: later(75).toISOString() }))).statusCode).toBe(409); // 3 per week
    await run(later(26));
    const [x2] = await db().select().from(broadcasts).where(eq(broadcasts.id, b2));
    expect((x2!.suppressed as Record<string, number>).user_weekly_cap).toBeGreaterThanOrEqual(1); // chloe allows 1/week
    expect((await db().select().from(notifications).where(and(eq(notifications.broadcastId, b2), eq(notifications.userId, ids.chloe))))).toHaveLength(0);
    await run(later(51));
    const [x3] = await db().select().from(broadcasts).where(eq(broadcasts.id, b3));
    expect((x3!.suppressed as Record<string, number>).business_cap).toBeGreaterThanOrEqual(1); // 2 per business per week
    expect(await db().select().from(notifications).where(and(eq(notifications.broadcastId, b3), eq(notifications.userId, ids.ben)))).toHaveLength(0);
  });

  it("counts opens, clicks, unsubscribes and reports in aggregate", async () => {
    const [n] = await db().select().from(notifications).where(and(eq(notifications.broadcastId, b1), eq(notifications.userId, ids.noor)));
    await req("POST", `/me/notifications/${n!.id}/read`, c.noor);
    await req("POST", `/me/notifications/${n!.id}/click`, c.noor);
    await req("POST", `/me/notifications/${n!.id}/click`, c.noor);
    expect((await req("POST", `/me/notifications/${n!.id}/click`, c.ben)).statusCode).toBe(404); // not ben's
    const [fn] = await db().select().from(notifications).where(and(eq(notifications.broadcastId, b1), eq(notifications.userId, ids.felix)));
    await req("POST", `/me/notifications/${fn!.id}/report`, c.felix, { reason: "spam" });
    const stats = (await req("GET", `/broadcasts/${b1}`, c.jake)).json().broadcast;
    expect(stats).toMatchObject({ opens: 1, clicks: 1, reports: 1 });
    expect(await db().select().from(moderationCases).where(and(eq(moderationCases.targetType, "broadcast"), eq(moderationCases.targetId, b1)))).toHaveLength(1);
    expect((await req("GET", `/broadcasts/${b1}`, c.layla)).statusCode).toBe(404);
  });

  it("one-click email unsubscribe works without signing in and rejects forged tokens", async () => {
    const token = unsubscribeToken(ctx.config.sessionSecret, ids.ben, northwindId);
    expect((await req("POST", "/unsubscribe", undefined, { token })).json()).toEqual({ business: "Northwind Outdoor" });
    expect((await req("POST", "/unsubscribe", undefined, { token: token.slice(0, -2) + "xx" })).statusCode).toBe(400);
    const oc = await ctx.app.inject({ method: "POST", url: `/api/v1/unsubscribe/one-click?token=${encodeURIComponent(unsubscribeToken(ctx.config.sessionSecret, ids.chloe, northwindId))}`, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "List-Unsubscribe=One-Click" });
    expect(oc.statusCode).toBe(200);
    const prefs = (await req("GET", "/me/notification-preferences", c.ben)).json();
    expect(prefs.subscriptions.find((s: { businessId: string }) => s.businessId === northwindId).status).toBe("unsubscribed");
  });

  it("service notices reach competition participants without marketing consent; marketing types can't", async () => {
    const [comp] = await db().select().from(broadcasts).where(eq(broadcasts.businessId, saffronId)); // seeded broadcast exists
    expect(comp).toBeTruthy();
    const spice = (await req("GET", `/businesses/${saffronId}/broadcasts`, c.layla)).json().competitions[0];
    const audience = { kind: "competition_participants", competitionId: spice.id };
    expect((await req("POST", `/businesses/${saffronId}/broadcasts`, c.layla, { type: "sale", title: "Sale", body: "Everything is 20% off.", audience })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${saffronId}/broadcasts`, c.layla, { type: "reward_update", title: "Judging update", body: "We're reviewing entries this week.", audience });
    expect(r.statusCode).toBe(201);
    await run();
    const got = await db().select().from(notifications).where(eq(notifications.broadcastId, r.json().broadcast.id));
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((n) => n.type === "competition.update" && n.category === "competitions")).toBe(true);
  });

  it("scheduled broadcasts can be cancelled before they start", async () => {
    const r = await req("POST", `/businesses/${saffronId}/broadcasts`, c.layla, draft({ title: "Weekend menu", link: "/b/saffron-and-salt", scheduledAt: later(30).toISOString() }));
    const id = r.json().broadcast.id;
    expect((await req("POST", `/broadcasts/${id}/cancel`, c.layla)).json().status).toBe("cancelled");
    await run(later(31));
    expect(await db().select().from(notifications).where(eq(notifications.broadcastId, id))).toHaveLength(0);
    expect((await req("POST", `/broadcasts/${id}/cancel`, c.layla)).statusCode).toBe(409);
  });
});

describe("inbox", () => {
  let convId: string;

  it("people start conversations; businesses can't cold-message", async () => {
    expect((await req("POST", `/businesses/${saffronId}/conversations`, c.layla, { body: "hello" })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${northwindId}/conversations`, c.sofia, { body: "Do you ship to Brazil?" });
    expect(r.statusCode).toBe(201);
    convId = r.json().conversationId;
    const inbox = (await req("GET", `/businesses/${northwindId}/inbox?view=requests`, c.jake)).json();
    expect(inbox.data.some((x: { id: string }) => x.id === convId)).toBe(true);
    expect(inbox.data.find((x: { id: string }) => x.id === convId).unread).toBe(true);
  });

  it("is private to the person and the business's inbox team", async () => {
    expect((await req("GET", `/conversations/${convId}`, c.layla)).statusCode).toBe(404);
    expect((await req("GET", `/conversations/${convId}`, c.ben)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${saffronId}/inbox`, c.omar)).statusCode).toBe(403); // content editor lacks inbox.reply
    expect((await req("POST", `/conversations/${convId}/messages`, c.layla, { body: "hi" })).statusCode).toBe(404);
  });

  it("limits unanswered messages and notifies the team once per unread batch", async () => {
    for (let i = 0; i < 4; i++) expect((await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: `Follow-up ${i}` })).statusCode).toBe(201);
    expect((await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: "Hello??" })).statusCode).toBe(409);
    const notes = await db().select().from(notifications).where(and(eq(notifications.userId, ids.jake), eq(notifications.type, "inbox.message")));
    expect(notes.filter((n) => n.link?.includes(convId))).toHaveLength(1);
    await req("GET", `/conversations/${convId}`, c.jake); // reads
    expect((await req("POST", `/conversations/${convId}/messages`, c.jake, { body: "Yes — 7–10 days to Brazil." })).statusCode).toBe(201);
    const [conv] = await db().select().from(conversations).where(eq(conversations.id, convId));
    expect(conv).toMatchObject({ status: "open", unansweredUserMessages: 0 });
    expect(conv!.firstResponseAt).not.toBeNull();
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, ids.sofia), eq(notifications.type, "message.reply")))).toHaveLength(1);
    expect((await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: "Great, thanks!" })).statusCode).toBe(201);
  });

  it("holds flagged messages for review: the sender sees it, the business doesn't", async () => {
    const r = await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: "Want free money? DM me" });
    expect(r.json().held).toBe(true);
    const mine = (await req("GET", `/conversations/${convId}`, c.sofia)).json().messages;
    const theirs = (await req("GET", `/conversations/${convId}`, c.jake)).json().messages;
    expect(mine.some((m: { status: string }) => m.status === "held")).toBe(true);
    expect(theirs.some((m: { body: string }) => m.body.includes("free money"))).toBe(false);
  });

  it("supports assignment, labels, escalation, closing and saved replies", async () => {
    expect((await req("PATCH", `/conversations/${convId}`, c.jake, { assignedTo: ids.sofia })).statusCode).toBe(400);
    expect((await req("PATCH", `/conversations/${convId}`, c.jake, { assignedTo: ids.jake, labels: ["Shipping", "shipping", "brazil"] })).json().conversation.labels).toEqual(["shipping", "brazil"]);
    expect((await req("PATCH", `/conversations/${convId}`, c.sofia, { status: "closed" })).statusCode).toBe(404); // customers can't manage
    expect((await req("POST", `/conversations/${convId}/escalate`, c.jake, { note: "Asking about customs fees" })).statusCode).toBe(200);
    const inbox = (await req("GET", `/businesses/${northwindId}/inbox?view=escalated`, c.jake)).json();
    expect(inbox.data.map((x: { id: string }) => x.id)).toContain(convId);
    expect((await req("PATCH", `/conversations/${convId}`, c.jake, { status: "closed" })).json().conversation.status).toBe("closed");

    const sr = await req("POST", `/businesses/${northwindId}/saved-replies`, c.jake, { title: "Shipping", body: "We ship worldwide in 7–10 days." });
    expect(sr.statusCode).toBe(201);
    expect((await req("DELETE", `/saved-replies/${sr.json().reply.id}`, c.layla)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${northwindId}/saved-replies`, c.jake)).json().data).toHaveLength(1);
  });

  it("blocking stops messages both ways and unsubscribes", async () => {
    await req("PUT", `/businesses/${northwindId}/subscription`, c.sofia, { subscribed: true });
    expect((await req("POST", `/conversations/${convId}/block`, c.sofia)).statusCode).toBe(200);
    expect((await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: "hi" })).statusCode).toBe(403);
    expect((await req("POST", `/conversations/${convId}/messages`, c.jake, { body: "hi" })).statusCode).toBe(403);
    expect((await req("PUT", `/businesses/${northwindId}/subscription`, c.sofia, { subscribed: true })).statusCode).toBe(400);
    const prefs = (await req("GET", "/me/notification-preferences", c.sofia)).json();
    expect(prefs.blocked.map((b: { id: string }) => b.id)).toContain(northwindId);
    await req("DELETE", `/businesses/${northwindId}/block`, c.sofia);
    expect((await req("POST", `/conversations/${convId}/messages`, c.sofia, { body: "Sorry, wrong button" })).statusCode).toBe(201);
  });
});

describe("account emails", () => {
  const tokenFrom = (text: string, path: string) => decodeURIComponent(new RegExp(`${path}\\?token=([^\\s"&]+)`).exec(text)![1]!);

  it("verifies email with a single-use token", async () => {
    const r = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: {
      email: "newbie@example.com", password: "Correct-horse-9", displayName: "New Bie", handle: "newbie", birthDate: "1995-05-05", country: "GB", acceptTerms: true,
    } });
    expect(r.statusCode).toBe(201);
    expect(r.json().user.emailVerified).toBe(false);
    const m = mail.sent.find((x) => x.to === "newbie@example.com" && x.tag === "auth.verify_email")!;
    const token = tokenFrom(m.text, "/verify-email");
    expect((await req("POST", "/auth/verify-email", undefined, { token })).statusCode).toBe(200);
    expect((await req("POST", "/auth/verify-email", undefined, { token })).statusCode).toBe(400); // used
    expect((await req("GET", "/me", cookieFrom(r))).json().user.emailVerified).toBe(true);
    const [t] = await db().select().from(emailTokens).where(eq(emailTokens.purpose, "verify_email"));
    expect(t!.tokenHash).not.toContain(token); // only a hash is stored
  });

  it("password reset: no account enumeration, single use, expires, signs out everywhere", async () => {
    const before = mail.sent.length;
    const unknown = await req("POST", "/auth/forgot-password", undefined, { email: "nobody@example.com" });
    const known = await req("POST", "/auth/forgot-password", undefined, { email: "ayesha@example.com" });
    expect(unknown.statusCode).toBe(202);
    expect(known.statusCode).toBe(202);
    expect(unknown.json()).toEqual(known.json());
    expect(mail.sent.length - before).toBe(1);
    const token = tokenFrom(mail.sent[0]!.text, "/reset-password");
    expect((await req("POST", "/auth/reset-password", undefined, { token, password: "short" })).statusCode).toBe(400);
    expect((await req("POST", "/auth/reset-password", undefined, { token, password: "New-password-2026" })).statusCode).toBe(200);
    expect((await req("POST", "/auth/reset-password", undefined, { token, password: "Another-pass-2026" })).statusCode).toBe(400);
    expect((await req("GET", "/me", c.ayesha)).statusCode).toBe(401); // old session revoked
    const again = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "ayesha@example.com", password: "New-password-2026" } });
    expect(again.statusCode).toBe(200);
    c.ayesha = cookieFrom(again);
    expect((await db().select().from(notifications).where(and(eq(notifications.userId, ids.ayesha), eq(notifications.type, "security.password_reset"))))).toHaveLength(1);

    await req("POST", "/auth/forgot-password", undefined, { email: "ayesha@example.com" });
    const t2 = tokenFrom(mail.sent[0]!.text, "/reset-password");
    await db().update(emailTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(emailTokens.userId, ids.ayesha), eq(emailTokens.purpose, "reset_password")));
    expect((await req("POST", "/auth/reset-password", undefined, { token: t2, password: "Expired-pass-2026" })).statusCode).toBe(400);
  });

  it("changing the password keeps this session and signs out the others", async () => {
    const other = (await login(ctx.app, "arjun@example.com")).cookie;
    expect((await req("POST", "/me/password", c.arjun, { currentPassword: "wrong", newPassword: "Brand-new-pass-1" })).statusCode).toBe(400);
    expect((await req("POST", "/me/password", c.arjun, { currentPassword: "VybeDemo2026!", newPassword: "Brand-new-pass-1" })).statusCode).toBe(200);
    expect((await req("GET", "/me", c.arjun)).statusCode).toBe(200);
    expect((await req("GET", "/me", other)).statusCode).toBe(401);
  });

  it("alerts on sign-in from a new device, once", async () => {
    const signIn = (ua: string) => ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", headers: { "user-agent": ua }, payload: { email: "noor@example.com", password: "VybeDemo2026!" } });
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
    await signIn(ua);
    await signIn(ua);
    const alerts = await db().select().from(notifications).where(and(eq(notifications.userId, ids.noor), eq(notifications.type, "security.new_login")));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.body).toContain("Chrome on Windows");
    void inArray;
  });
});
