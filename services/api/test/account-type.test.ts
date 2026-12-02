/**
 * Personal and business accounts: business accounts run competitions (and see their stats); only personal accounts
 * enter, vote and like entries.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookieFrom, login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
let layla: string, jake: string, ben: string, chloe: string, compete: string;
let spiceId: string, entryVideoId: string, plainVideoId: string;
const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

beforeAll(async () => {
  ctx = await setup();
  [layla, jake, ben, chloe, compete] = (await Promise.all(
    ["layla@saffronandsalt.example", "jake@northwindoutdoor.example", "ben@example.com", "chloe@example.com", "compete@example.com"].map((e) => login(ctx.app, e)),
  )).map((r) => r.cookie) as [string, string, string, string, string];
  const list = (await req("GET", "/competitions?status=active")).json().data as { id: string; title: string }[];
  spiceId = list.find((c) => c.title === "The Spice Challenge")!.id;
  const gallery = (await req("GET", `/competitions/${spiceId}/gallery`)).json();
  entryVideoId = gallery.entries[0].videoId;
  const biz = (await req("GET", "/businesses/saffron-and-salt")).json().business;
  const vids = (await req("GET", `/businesses/${biz.id}/videos?limit=10`)).json().data as { id: string }[];
  const entryIds = new Set((gallery.entries as { videoId: string }[]).map((e) => e.videoId));
  plainVideoId = vids.find((v) => !entryIds.has(v.id))!.id;
});
afterAll(async () => { await ctx.close(); });

describe("account types", () => {
  it("signs up as personal by default, or as a business", async () => {
    const base = { password: "Correct-Horse-9", birthDate: "1990-01-01", country: "GB", acceptTerms: true };
    const p = await req("POST", "/auth/register", undefined, { ...base, email: "p1@example.com", handle: "p.one", displayName: "Pat One" });
    expect(p.statusCode).toBe(201);
    expect(p.json().user.accountType).toBe("personal");
    const b = await req("POST", "/auth/register", undefined, { ...base, email: "b1@example.com", handle: "b.one", displayName: "Biz One", accountType: "business" });
    expect(b.json().user.accountType).toBe("business");
    const me = (await req("GET", "/me", cookieFrom(b))).json().user;
    expect(me.accountType).toBe("business");
    expect((await req("POST", "/auth/register", undefined, { ...base, email: "x1@example.com", handle: "x.one", displayName: "X One", accountType: "agency" })).statusCode).toBe(400);
  });

  it("seeds business owners as business accounts and shoppers as personal", async () => {
    expect((await req("GET", "/me", layla)).json().user.accountType).toBe("business");
    expect((await req("GET", "/me", ben)).json().user.accountType).toBe("personal");
  });

  it("business accounts can't enter competitions", async () => {
    const asJake = (await req("GET", `/competitions/${spiceId}`, jake)).json();
    const v = (asJake.data ?? asJake).viewer;
    expect(v.eligibility.eligible).toBe(false);
    expect(v.eligibility.reasons.map((r: { code: string }) => r.code)).toContain("business_account");
    const asCompete = (await req("GET", `/competitions/${spiceId}`, compete)).json();
    expect((asCompete.data ?? asCompete).viewer.eligibility.eligible).toBe(true);
  });

  it("business accounts can't like entries, but can like other videos", async () => {
    expect((await req("PUT", `/videos/${entryVideoId}/like`, jake)).statusCode).toBe(403);
    expect((await req("PUT", `/videos/${plainVideoId}/like`, jake)).statusCode).toBe(200);
    expect((await req("PUT", `/videos/${entryVideoId}/like`, ben)).statusCode).toBe(200);
  });

  it("switches type only when it's safe", async () => {
    // Chloé has an entry waiting for review in an open competition.
    expect((await req("PUT", "/me/account-type", chloe, { accountType: "business" })).statusCode).toBe(409);
    // Layla owns a business.
    expect((await req("PUT", "/me/account-type", layla, { accountType: "personal" })).statusCode).toBe(409);
    expect((await req("PUT", "/me/account-type", compete, { accountType: "business" })).json().user.accountType).toBe("business");
    expect((await req("PUT", "/me/account-type", compete, { accountType: "personal" })).json().user.accountType).toBe("personal");
    expect((await req("PUT", "/me/account-type", compete, { accountType: "admin" })).statusCode).toBe(400);
  });
});

describe("competition stats for the business", () => {
  it("shows entrants and how their entries perform", async () => {
    const res = await req("GET", `/competitions/${spiceId}/stats`, layla);
    expect(res.statusCode).toBe(200);
    const s = res.json();
    expect(s.totals.entries).toBeGreaterThanOrEqual(4);
    expect(s.totals.entrants).toBeGreaterThanOrEqual(4);
    expect(s.totals.views).toBe(s.entries.reduce((n: number, e: { views: number }) => n + e.views, 0));
    expect(s.entries[0]).toMatchObject({ entrant: { handle: expect.any(String) }, videoId: expect.any(String) });
    // Sorted by views, most first.
    const views = s.entries.map((e: { views: number }) => e.views);
    expect([...views].sort((a, b) => b - a)).toEqual(views);
    expect(s.entriesPerDay.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(s.totals.entries);
  });

  it("includes vote counts for public-vote competitions, ranked by votes", async () => {
    expect((await req("GET", `/competitions/${spiceId}/stats`, layla)).json()).toMatchObject({ voting: false, totals: { votes: 0 } });

    const marco = (await login(ctx.app, "marco@brewlab.example")).cookie;
    const latteId = ((await req("GET", "/competitions?status=active")).json().data as { id: string; title: string }[]).find((c) => c.title === "Latte Art Showdown")!.id;
    const before = (await req("GET", `/competitions/${latteId}/stats`, marco)).json();
    expect(before.voting).toBe(true);
    // Seeded: 9 + 7 + 5 + 4 + 2 valid votes.
    expect(before.totals.votes).toBe(27);
    expect(before.totals.votes).toBe(before.entries.reduce((n: number, e: { votes: number }) => n + e.votes, 0));
    expect(before.votesPerDay.reduce((n: number, d: { count: number }) => n + d.count, 0)).toBe(27);
    const votes = before.entries.map((e: { votes: number }) => e.votes);
    expect([...votes].sort((a, b) => b - a)).toEqual(votes);
    expect(before.entries[0]).toMatchObject({ entrant: { handle: "diego.grills" }, votes: 9 });

    // A new vote shows up straight away for the team.
    const last = before.entries.at(-1) as { entryId: string; votes: number };
    expect((await req("POST", `/competitions/${latteId}/votes`, compete, { entryId: last.entryId })).statusCode).toBeLessThan(300);
    const after = (await req("GET", `/competitions/${latteId}/stats`, marco)).json();
    expect(after.totals.votes).toBe(28);
    expect(after.entries.find((e: { entryId: string }) => e.entryId === last.entryId).votes).toBe(last.votes + 1);
  });

  it("is only for the business's own team", async () => {
    expect([403, 404]).toContain((await req("GET", `/competitions/${spiceId}/stats`, jake)).statusCode);
    expect([403, 404]).toContain((await req("GET", `/competitions/${spiceId}/stats`, ben)).statusCode);
    expect((await req("GET", `/competitions/${spiceId}/stats`)).statusCode).toBe(401);
  });
});
