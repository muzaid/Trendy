/**
 * Share sheet tracking: each share records its platform; businesses see shares by platform in analytics.
 */
import { shareEvents } from "@vybe/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
let layla: string;
let ben: string;
let videoId: string;
let businessId: string;
const req = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

beforeAll(async () => {
  ctx = await setup();
  layla = (await login(ctx.app, "layla@saffronandsalt.example")).cookie;
  ben = (await login(ctx.app, "ben@example.com")).cookie;
  const biz = (await req("GET", "/businesses/saffron-and-salt")).json().business;
  businessId = biz.id;
  videoId = (await req("GET", `/businesses/${businessId}/videos?limit=1`)).json().data[0].id;
});
afterAll(async () => { await ctx.close(); });

describe("share tracking", () => {
  it("records the platform, anonymously or signed in", async () => {
    expect((await req("POST", `/videos/${videoId}/shares`, ben, { channel: "whatsapp" })).statusCode).toBe(202);
    expect((await req("POST", `/videos/${videoId}/shares`, undefined, { channel: "whatsapp" })).statusCode).toBe(202);
    expect((await req("POST", `/videos/${videoId}/shares`, ben, { channel: "telegram" })).statusCode).toBe(202);
    expect((await req("POST", `/videos/${videoId}/shares`)).statusCode).toBe(202); // older clients: no platform
    const rows = await ctx.handle.db.select().from(shareEvents).where(eq(shareEvents.videoId, videoId));
    expect(rows.map((r) => r.channel).sort()).toEqual(["other", "telegram", "whatsapp", "whatsapp"]);
  });

  it("rejects unknown platforms", async () => {
    expect((await req("POST", `/videos/${videoId}/shares`, ben, { channel: "myspace" })).statusCode).toBe(400);
  });

  it("shows the business its shares by platform, most first", async () => {
    const a = (await req("GET", `/businesses/${businessId}/analytics?days=7`, layla)).json();
    expect(a.sharesByChannel[0]).toEqual({ channel: "whatsapp", shares: 2 });
    expect(a.sharesByChannel.map((r: { channel: string }) => r.channel)).toEqual(expect.arrayContaining(["telegram", "other"]));
    expect((await req("GET", `/businesses/${businessId}/analytics?days=7`, ben)).statusCode).toBe(404);
  });
});

describe("my entry stats", () => {
  let arjun: string;
  let entryId: string;
  let entryVideo: string;
  beforeAll(async () => {
    arjun = (await login(ctx.app, "arjun@example.com")).cookie;
    const mine = (await req("GET", "/me/entries", arjun)).json().data;
    entryId = mine[0].id;
    entryVideo = mine[0].video.id;
  });

  it("counts visits that arrive through shared links, by platform", async () => {
    expect((await req("POST", `/videos/${entryVideo}/visits`, undefined, { channel: "whatsapp" })).statusCode).toBe(202);
    expect((await req("POST", `/videos/${entryVideo}/visits`, undefined, { channel: "whatsapp" })).statusCode).toBe(202);
    expect((await req("POST", `/videos/${entryVideo}/visits`, undefined, { channel: "nope" })).statusCode).toBe(400);
    await req("POST", `/videos/${entryVideo}/shares`, arjun, { channel: "telegram" });
    const s = (await req("GET", `/me/entries/${entryId}`, arjun)).json();
    expect(s.visitsByChannel).toEqual([{ channel: "whatsapp", count: 2 }]);
    expect(s.sharesByChannel).toEqual([{ channel: "telegram", count: 1 }]);
    expect(s.video.id).toBe(entryVideo);
    expect(s.competition).toMatchObject({ voting: false });
    expect(Array.isArray(s.daily)).toBe(true);
  });

  it("is private to the entrant", async () => {
    expect((await req("GET", `/me/entries/${entryId}`, ben)).statusCode).toBe(404);
    expect((await req("GET", `/me/entries/${entryId}`)).statusCode).toBe(401);
  });

  it("tells the entrant when their entry passes a view milestone", async () => {
    const { videos, notifications } = await import("@vybe/db");
    await ctx.handle.db.update(videos).set({ viewCount: 9 }).where(eq(videos.id, entryVideo));
    expect((await req("POST", `/videos/${entryVideo}/views`, ben, { watchMs: 4000, completed: true })).statusCode).toBeLessThan(300);
    const notes = await ctx.handle.db.select().from(notifications).where(eq(notifications.type, "entry.milestone"));
    expect(notes.map((n) => n.title)).toEqual(["Your entry hit 10 views 🎉"]);
    expect(notes[0]!.link).toBe(`/me/entries/${entryId}`);
  });
});
