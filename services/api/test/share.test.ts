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
