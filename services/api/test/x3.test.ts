/**
 * Expansion X3 — feed controls, similar offerings, Trend Radar, local discovery, creators and collaborations,
 * affiliate marketplace with signed postbacks, and the Earnings Center.
 */
import { affiliateConversions, businesses, collaborations, products, videos } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signPostback, tickAffiliates } from "../src/modules/affiliates";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const c = {} as Record<"layla" | "jake" | "ben" | "noor" | "sofia" | "arjun" | "tom" | "maya", string>;
const ids = {} as Record<keyof typeof c, string>;
let saffron: string, northwind: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;

beforeAll(async () => {
  ctx = await setup();
  const emails = { layla: "layla@saffronandsalt.example", jake: "jake@northwindoutdoor.example", ben: "ben@example.com", noor: "noor@example.com", sofia: "sofia@example.com", arjun: "arjun@example.com", tom: "tom@example.com", maya: "maya@example.com" };
  for (const [k, email] of Object.entries(emails)) {
    const r = await login(ctx.app, email);
    c[k as keyof typeof c] = r.cookie;
    ids[k as keyof typeof c] = r.me.id;
  }
  const bs = await db().select().from(businesses);
  saffron = bs.find((b) => b.slug === "saffron-and-salt")!.id;
  northwind = bs.find((b) => b.slug === "northwind-outdoor")!.id;
});
afterAll(async () => { await ctx?.close(); });

describe("personalised feed controls", () => {
  it("explains every For You recommendation", async () => {
    const r = (await req("GET", "/feed?tab=for_you&limit=8", c.ben)).json();
    expect(r.data.filter((v: { sponsored?: unknown }) => !v.sponsored).every((v: { reasons?: string[] }) => Array.isArray(v.reasons) && v.reasons.length > 0)).toBe(true);
  });

  it("spreads sources out: never three from the same business in a row", async () => {
    const r = (await req("GET", "/feed?tab=for_you&limit=20", c.maya)).json().data.filter((v: { sponsored?: unknown }) => !v.sponsored);
    const keys = r.map((v: { business: { id: string } | null; creator: { handle: string } }) => v.business?.id ?? v.creator.handle);
    for (let i = 2; i < keys.length; i++) expect(keys[i] === keys[i - 1] && keys[i] === keys[i - 2]).toBe(false);
  });

  it("hide and show-less take effect, are listed, and can be reset", async () => {
    const first = (await req("GET", "/feed?tab=for_you&limit=8", c.ben)).json().data.find((v: { sponsored?: unknown }) => !v.sponsored);
    expect((await req("POST", "/feed/feedback", c.ben, { kind: "hide_video", targetId: first.id })).statusCode).toBe(201);
    expect((await req("POST", "/feed/feedback", c.ben, { kind: "less_category", targetId: "gaming" })).statusCode).toBe(201);
    const all = [];
    let cursor: string | null = null;
    for (let i = 0; i < 4; i++) {
      const page: { data: { id: string; sponsored?: unknown }[]; nextCursor: string | null } = (await req("GET", `/feed?tab=for_you&limit=20${cursor ? `&cursor=${cursor}` : ""}`, c.ben)).json();
      all.push(...page.data.filter((v: { sponsored?: unknown }) => !v.sponsored));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(all.some((v: { id: string }) => v.id === first.id)).toBe(false);
    const prefs = (await req("GET", "/me/feed-preferences", c.ben)).json().data;
    expect(prefs.map((p: { label: string }) => p.label)).toEqual(expect.arrayContaining(["A hidden video", expect.stringMatching(/^Less /)]));
    expect((await req("DELETE", "/me/feed-preferences", c.ben)).statusCode).toBe(204);
    expect((await req("GET", "/me/feed-preferences", c.ben)).json().data).toEqual([]);
    expect((await req("POST", "/feed/feedback", undefined, { kind: "hide_video", targetId: first.id })).statusCode).toBe(401);
  });
});

describe("video-to-product: similar offerings", () => {
  it("suggests comparable items from other businesses only", async () => {
    const [shell] = await db().select().from(products).where(eq(products.title, "Trail Shell 3L Jacket"));
    const r = (await req("GET", `/products/${shell!.id}/similar`)).json();
    expect(r.data.every((p: { business: { id: string } }) => p.business.id !== northwind)).toBe(true);
  });
});

describe("Live Trend Radar", () => {
  it("only shows trends that clear the privacy and concentration thresholds, with reasons", async () => {
    const r = (await req("GET", "/trends?window=28d")).json();
    expect(r.rules.minUniqueViewers).toBeGreaterThan(0);
    for (const t of r.trends) {
      expect(t.sources).toBeGreaterThanOrEqual(r.rules.minSources);
      expect(t.views).toBeGreaterThanOrEqual(r.rules.minViews);
      expect(t.signals.length).toBe(3);
    }
    expect(r.withheld).toEqual(expect.objectContaining({ privacy: expect.any(Number), concentration: expect.any(Number) }));
    expect((await req("GET", "/trends?window=1y")).statusCode).toBe(400);
  });
});

describe("local discovery", () => {
  it("finds businesses in and around a chosen city, without storing location", async () => {
    const r = (await req("GET", "/local?city=ae-dubai&radius=50")).json();
    expect(r.businesses.map((b: { slug: string }) => b.slug)).toContain("saffron-and-salt");
    expect(r.area.map((a: { id: string }) => a.id)).toEqual(["ae-dubai", "ae-sharjah"]);
    expect(r.privacy).toMatch(/isn't stored/);
    expect((await req("GET", "/local?city=atlantis")).statusCode).toBe(404);
    expect((await req("GET", "/local?city=ae-dubai&radius=33")).statusCode).toBe(400);
  });
  it("businesses can only pick a city in their own country", async () => {
    expect((await req("PATCH", `/businesses/${saffron}`, c.layla, { city: "gb-london" })).statusCode).toBe(400);
    expect((await req("PATCH", `/businesses/${saffron}`, c.layla, { city: "ae-sharjah" })).statusCode).toBe(200);
    await req("PATCH", `/businesses/${saffron}`, c.layla, { city: "ae-dubai" });
  });
});

describe("creators, briefs and collaborations", () => {
  let collabId: string;
  let deliverableId: string;

  it("adults opt in to a creator profile; audience numbers only when shared", async () => {
    const body = { headline: "Weekend hiker reviewing outdoor gear honestly", categories: ["fitness"], city: "us-denver" };
    expect((await req("PUT", "/me/creator", c.tom, body)).statusCode).toBe(403);
    expect((await req("PUT", "/me/creator", c.ben, { ...body, city: "gb-london" })).statusCode).toBe(400);
    expect((await req("PUT", "/me/creator", c.ben, body)).statusCode).toBe(200);
    const list = (await req("GET", "/creators")).json().data;
    expect(list.find((x: { handle: string }) => x.handle === "sofia.eats").stats).not.toBeNull();
    expect(list.find((x: { handle: string }) => x.handle === "noor.cooks").stats).toBeNull();
  });

  it("briefs are shown to creators in the right countries; applying needs a profile", async () => {
    const noor = (await req("GET", "/briefs", c.noor)).json().data;
    expect(noor[0]).toMatchObject({ title: "Winter menu tasting videos", myApplication: "submitted" });
    expect((await req("GET", "/briefs", c.ben)).json().data).toEqual([]);
    const briefId = noor[0].id;
    expect((await req("POST", `/briefs/${briefId}/apply`, c.ben, { pitch: "I would love to do this — I eat a lot of mezze on my hikes, honestly.", proposedFeeMinor: 50000 })).statusCode).toBe(403);
    expect((await req("POST", `/briefs/${briefId}/apply`, c.maya, { pitch: "I would love to do this — I eat a lot of mezze on my weekends.", proposedFeeMinor: 50000 })).statusCode).toBe(403);
  });

  it("an accepted application becomes a collaboration the creator must accept", async () => {
    const brief = (await req("GET", `/businesses/${saffron}/briefs`, c.layla)).json().data[0];
    expect(brief.applications).toBe(1); // regression: correlated count must reference the outer brief
    const apps = (await req("GET", `/briefs/${brief.id}/applications`, c.layla)).json().data;
    const r = await req("POST", `/applications/${apps[0].id}/accept`, c.layla, { feeMinor: 90000, dueAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), deliverables: ["One 45-second tasting video"] });
    expect(r.statusCode).toBe(201);
    collabId = r.json().collaboration.id;
    expect((await req("GET", `/collaborations/${collabId}`, c.ben)).statusCode).toBe(404);
    expect((await req("POST", `/collaborations/${collabId}/accept`, c.layla)).statusCode).toBe(409);
    const accepted = (await req("POST", `/collaborations/${collabId}/accept`, c.noor)).json().collaboration;
    expect(accepted).toMatchObject({ status: "active", side: "creator" });
    expect(accepted.paymentNote).toMatch(/isn't paid through VYBE/);
    deliverableId = accepted.deliverables[0].id;
  });

  it("deliverables must be disclosed as paid partnerships; review loops until approved", async () => {
    const [video] = await db().select().from(videos).where(and(eq(videos.ownerUserId, ids.noor), eq(videos.status, "published"))).limit(1);
    await db().update(videos).set({ isSponsored: false }).where(eq(videos.id, video!.id));
    const path = `/collaborations/${collabId}/deliverables/${deliverableId}`;
    expect((await req("POST", `${path}/submit`, c.noor, { videoId: video!.id })).statusCode).toBe(409);
    await db().update(videos).set({ isSponsored: true }).where(eq(videos.id, video!.id));
    expect((await req("POST", `${path}/submit`, c.noor, { videoId: video!.id })).statusCode).toBe(200);
    expect((await req("POST", `${path}/review`, c.layla, { decision: "changes" })).statusCode).toBe(400);
    expect((await req("POST", `${path}/review`, c.layla, { decision: "changes", feedback: "Please show the dish name on screen." })).json().collaboration.deliverables[0].status).toBe("changes_requested");
    await req("POST", `${path}/submit`, c.noor, { videoId: video!.id });
    const done = (await req("POST", `${path}/review`, c.layla, { decision: "approve" })).json().collaboration;
    expect(done.status).toBe("completed");
    const earnings = (await req("GET", "/me/earnings", c.noor)).json();
    const fee = earnings.categories.find((x: { key: string }) => x.key === "campaign_fee");
    expect(fee.totals).toEqual([{ currency: "AED", available: 90000, pending: 0, held: 0 }]);
    expect(earnings.payouts.available).toBe(false);
  });

  it("businesses invite creators directly; team members can't be hired", async () => {
    const base = { title: "Gear review", brief: "Review the Trail Shell on a real hike, honestly — pros and cons both welcome.", currency: "USD", feeMinor: 30000, usageRights: "Shared on our profile for 3 months.", dueAt: new Date(Date.now() + 10 * 86_400_000).toISOString(), deliverables: ["One 60-second review video"] };
    expect((await req("POST", `/businesses/${northwind}/collaborations`, c.jake, { ...base, creatorHandle: "maya.makes" })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${northwind}/collaborations`, c.jake, { ...base, creatorHandle: "arjun.moves" });
    expect(r.json().collaboration.status).toBe("invited");
    expect((await req("POST", `/collaborations/${r.json().collaboration.id}/decline`, c.arjun)).json().collaboration.status).toBe("declined");
  });

  it("collaboration disputes go to VYBE through the Support Center", async () => {
    const [col] = await db().select().from(collaborations).where(eq(collaborations.reference, "CO-SPCE01"));
    const r = await req("POST", "/support/cases", c.sofia, { category: "campaign", subject: "Usage rights question", description: "The business wants to use my video in paid ads, which isn't in our agreement.", link: { type: "collaboration", id: col!.id } });
    expect(r.json().case).toMatchObject({ responsibility: "platform", business: { id: saffron } });
    expect((await req("POST", "/support/cases", c.ben, { category: "campaign", subject: "Not my collab", description: "Trying to open a case about someone else's collaboration.", link: { type: "collaboration", id: col!.id } })).statusCode).toBe(404);
  });
});

describe("affiliate marketplace", () => {
  let code: string;
  let secret: string;
  const postback = (body: object, sig?: string) => {
    const raw = JSON.stringify(body);
    return ctx.app.inject({ method: "POST", url: "/api/v1/affiliate/postback", headers: { "content-type": "application/json", "x-vybe-business": northwind, "x-vybe-signature": sig ?? signPostback(secret, raw) }, payload: raw });
  };

  it("creators join offers and get a code; team members can't", async () => {
    const offers = (await req("GET", "/affiliate-offers", c.ben)).json();
    expect(offers.disclosure).toMatch(/Creators must tell viewers/);
    const offer = offers.data.find((o: { business: { slug: string } }) => o.business.slug === "northwind-outdoor");
    const r = await req("POST", `/affiliate-offers/${offer.id}/join`, c.ben);
    expect(r.statusCode).toBe(201);
    code = r.json().link.code;
    expect(code).toMatch(/^BENOUTSI-[2-9A-HJKMNP-Z]{4}$/);
    expect((await req("POST", `/affiliate-offers/${offer.id}/join`, c.ben)).statusCode).toBe(409);
    expect((await req("POST", `/affiliate-offers/${offer.id}/join`, c.jake)).statusCode).toBe(403);
  });

  it("tracking links count clicks and carry the code to checkout", async () => {
    const r = await ctx.app.inject({ method: "GET", url: `/api/v1/r/${code}` });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toContain(`aff=${code}`);
    const [shell] = await db().select().from(products).where(eq(products.title, "Trail Shell 3L Jacket"));
    const out = (await req("POST", `/products/${shell!.id}/outbound`, c.maya, { affCode: code })).json();
    expect(out.url).toContain(`vybe_aff=${code}`);
    const bad = (await req("POST", `/products/${shell!.id}/outbound`, c.maya, { affCode: "NOPE-1234" })).json();
    expect(bad.url).not.toContain("vybe_aff");
  });

  it("only signed postbacks count; commissions are idempotent, windowed and reversible", async () => {
    expect((await req("POST", `/businesses/${northwind}/postback-key`, c.ben)).statusCode).toBe(404);
    const k = (await req("POST", `/businesses/${northwind}/postback-key`, c.jake)).json();
    secret = k.secret;
    expect(secret).toMatch(/^vpk_/);
    // The click happens after the code was created (earlier clicks can't be attributed to it).
    const purchase = { code, orderRef: "NW-T1", event: "purchase", amountMinor: 24900, currency: "USD", clickedAt: new Date().toISOString() };
    expect((await postback(purchase, "0".repeat(64))).statusCode).toBe(403);
    const a = (await postback(purchase)).json();
    expect(a).toMatchObject({ accepted: true, duplicate: false, commissionMinor: 2490, held: false });
    expect((await postback(purchase)).json().duplicate).toBe(true);
    expect((await postback({ ...purchase, orderRef: "NW-OLD", clickedAt: new Date(Date.now() - 40 * 86_400_000).toISOString() })).json().accepted).toBe(false);

    let e = (await req("GET", "/me/earnings", c.ben)).json().categories.find((x: { key: string }) => x.key === "affiliate_commission");
    expect(e.totals[0]).toMatchObject({ currency: "USD", pending: 2490, available: 0 });

    // Returns window passes → available; a later refund reverses it.
    await db().update(affiliateConversions).set({ availableAt: new Date(Date.now() - 1000) }).where(eq(affiliateConversions.orderRef, "NW-T1"));
    expect((await tickAffiliates(db())).released).toBeGreaterThanOrEqual(1);
    expect((await tickAffiliates(db())).released).toBe(0);
    e = (await req("GET", "/me/earnings", c.ben)).json().categories.find((x: { key: string }) => x.key === "affiliate_commission");
    expect(e.totals[0]).toMatchObject({ pending: 0, available: 2490 });
    const refund = (await postback({ ...purchase, event: "refund", amountMinor: 24900 })).json();
    expect(refund.commissionReversedMinor).toBe(2490);
    e = (await req("GET", "/me/earnings", c.ben)).json().categories.find((x: { key: string }) => x.key === "affiliate_commission");
    expect(e.totals[0]).toMatchObject({ available: 0 });
  });

  it("businesses see creators, sales and what's owed; the secret is never shown again", async () => {
    const r = (await req("GET", `/businesses/${northwind}/affiliates`, c.jake)).json();
    expect(r.postbackKey.lastFour).toBe(secret.slice(-4));
    expect(JSON.stringify(r)).not.toContain(secret);
    expect(r.links.find((l: { code: string }) => l.code === code).sales).toBe(1);
  });
});
