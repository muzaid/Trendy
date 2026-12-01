/**
 * Expansion X5: the Smart Campaign Builder (validation, labelled estimates, launch confirmation, schedule and
 * interest targeting), signed conversion postbacks and the conversions report, and live shopping upgrades
 * (broadcast types, disclosures, multiple pins, captions, health, product taps, replays, summary).
 */
import { adCampaigns, adClicks, auditLogs, businesses, liveEvents, productVariants, products, users, videos } from "@vybe/db";
import { and, eq, isNotNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signPostback } from "../src/modules/affiliates";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const EMAIL = {
  layla: "layla@saffronandsalt.example", ben: "ben@example.com", maya: "maya@example.com", tom: "tom@example.com", noor: "noor@example.com", mod: "trust@vybe.example",
} as const;
type Who = keyof typeof EMAIL;
const c = {} as Record<Who, string>;
let saffron: string;
let northwind: string;
let videoId: string;
let productIds: string[];
let competitionId: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;
const DAY = 86_400_000;

const draft = (over: Record<string, unknown> = {}) => ({
  name: "Za'atar week", objective: "product_traffic", cta: "shop_now", format: "product_video", videoId, productId: productIds[0], currency: "USD", budget: "20",
  startAt: new Date(Date.now() - 60_000).toISOString(), endAt: new Date(Date.now() + 7 * DAY).toISOString(), countries: ["US"], ...over,
});

beforeAll(async () => {
  ctx = await setup();
  for (const k of Object.keys(EMAIL) as Who[]) c[k] = (await login(ctx.app, EMAIL[k])).cookie;
  const s = (slug: string) => db().select().from(businesses).where(eq(businesses.slug, slug)).then((r) => r[0]!.id);
  saffron = await s("saffron-and-salt");
  northwind = await s("northwind-outdoor");
  videoId = (await db().select().from(videos).where(and(eq(videos.businessId, saffron), eq(videos.status, "published"), eq(videos.visibility, "public"))).limit(1))[0]!.id;
  productIds = (await db().select().from(products).where(and(eq(products.businessId, saffron), eq(products.status, "active"), isNotNull(products.checkoutUrl)))).map((p) => p.id);
  // Saffron's seeded products ship to the Gulf; this test advertises to the US.
  await db().update(products).set({ shipsTo: ["AE", "US", "GB"] }).where(eq(products.businessId, saffron));
  competitionId = (await req("GET", `/businesses/${saffron}/competitions`, c.layla)).json().data.find((x: { status: string }) => x.status === "active").id;
  // Only this test's campaigns should deliver.
  await db().update(adCampaigns).set({ status: "paused" });
});
afterAll(async () => { await ctx.close(); });

describe("Smart Campaign Builder", () => {
  it("lists goals with honest availability", async () => {
    const b = (await req("GET", `/businesses/${saffron}/campaign-builder`, c.layla)).json();
    const conv = b.goals.find((g: { key: string }) => g.key === "conversions");
    expect(conv).toMatchObject({ available: false });
    expect(conv.unavailableReason).toMatch(/postback key/);
    expect(b.goals.find((g: { key: string }) => g.key === "competition_entries").available).toBe(true);
    expect(b.interests.some((i: { slug: string }) => i.slug === "health")).toBe(false); // restricted categories can't be targeted
    expect(b.billing).toBe("mock");
    expect((await req("GET", `/businesses/${saffron}/campaign-builder`, c.ben)).statusCode).toBe(404);
  });

  it("checks every rule on the server and gives labelled estimates", async () => {
    const est = (body: object) => req("POST", `/businesses/${saffron}/campaign-estimate`, c.layla, body);
    expect((await est(draft({ cta: "enter_now" }))).statusCode).toBe(400);
    expect((await est(draft({ objective: "conversions" }))).json().error.message).toMatch(/postback key/);
    expect((await est(draft({ interests: ["health"] }))).statusCode).toBe(400);
    expect((await est(draft({ objective: "competition_entries", cta: "enter_now", format: "video", productId: null, competitionId: randomUUID() }))).statusCode).toBe(400);
    // Sundays 09:00–10:00 only, but the campaign runs Monday 4 to Saturday 9 January: no delivery hours at all.
    expect((await est(draft({ schedule: { days: [0], startHour: 9, endHour: 10, timeZone: "UTC" }, startAt: "2027-01-04T00:00:00Z", endAt: "2027-01-09T00:00:00Z" }))).json().error.message).toMatch(/no hours/);
    expect((await est(draft({ budget: "1" }))).statusCode).toBe(400);
    expect((await est(draft({ countries: ["US", "DE"] }))).json().error.message).toMatch(/doesn't ship to: DE/);
    const ok = (await est(draft({ interests: ["travel"] }))).json();
    expect(ok.estimate).toMatchObject({ impressionsMax: 4000, audience: "Fewer than 100", audienceTooSmall: true, clicks: null, conversions: null });
    expect(ok.estimate.note).toMatch(/not a guarantee/);
    expect(ok.estimate.clicksBasis).toMatch(/Not enough history/);
  });

  it("launches only with an explicit, matching confirmation, once per request", async () => {
    const requestId = randomUUID();
    const body = (over: object = {}) => ({ draft: draft({ interests: ["travel"] }), confirm: { budget: "20", currency: "USD", accepted: true }, requestId, ...over });
    expect((await req("POST", `/businesses/${saffron}/campaigns`, c.layla, body({ confirm: { budget: "200", currency: "USD", accepted: true } }))).statusCode).toBe(400);
    expect((await req("POST", `/businesses/${saffron}/campaigns`, c.layla, body({ confirm: { budget: "20", currency: "USD", accepted: false } }))).statusCode).toBe(400);
    const first = await req("POST", `/businesses/${saffron}/campaigns`, c.layla, body());
    expect(first.statusCode, first.body).toBe(201);
    const again = await req("POST", `/businesses/${saffron}/campaigns`, c.layla, body());
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ duplicate: true, campaign: { id: first.json().campaign.id } });
    const [camp] = await db().select().from(adCampaigns).where(eq(adCampaigns.id, first.json().campaign.id));
    expect(camp).toMatchObject({ status: "in_review", format: "product_video", cta: "shop_now", interests: ["travel"], attributionDays: 7 });
    expect(camp!.launchConfirmedAt).not.toBeNull();
    expect((camp!.estimate as { audience: string }).audience).toBe("Fewer than 100");
    const logs = await db().select().from(auditLogs).where(and(eq(auditLogs.action, "ad.submitted"), eq(auditLogs.targetId, camp!.id)));
    expect(logs).toHaveLength(1);
    // The old form can't create purchase campaigns.
    expect((await req("POST", `/businesses/${saffron}/ads`, c.layla, { name: "Old", objective: "conversions", videoId, currency: "USD", budget: "20", startAt: draft().startAt, endAt: draft().endAt, countries: ["US"] })).statusCode).toBe(400);
  });

  it("delivers only to people with a chosen interest, inside the schedule", async () => {
    const [camp] = await db().select().from(adCampaigns).where(and(eq(adCampaigns.businessId, saffron), eq(adCampaigns.status, "in_review")));
    expect((await req("POST", `/admin/ads/${camp!.id}/review`, c.mod, { decision: "approve" })).json().status).toBe("active");
    const sponsored = async (cookie: string) => ((await req("GET", "/feed?tab=for_you&limit=8", cookie)).json().data as { sponsored?: { campaignId: string; cta: string; destination: string } }[]).filter((x) => x.sponsored);
    const ben = await sponsored(c.ben); // US, interests include travel
    expect(ben).toHaveLength(1);
    expect(ben[0]!.sponsored).toMatchObject({ campaignId: camp!.id, cta: "Shop now", destination: `/p/${productIds[0]}` });
    expect(await sponsored(c.maya)).toHaveLength(0); // US, but no matching interest
    const hour = new Date().getUTCHours();
    await db().update(adCampaigns).set({ schedule: { days: [0, 1, 2, 3, 4, 5, 6], startHour: (hour + 2) % 22, endHour: (hour + 2) % 22 + 1, timeZone: "UTC" } }).where(eq(adCampaigns.id, camp!.id));
    expect(await sponsored(c.ben)).toHaveLength(0); // outside the schedule
    await db().update(adCampaigns).set({ schedule: null }).where(eq(adCampaigns.id, camp!.id));
  });
});

describe("conversions", () => {
  let secret: string;
  let campaignId: string;
  let clickId: string;
  const postback = (body: object, sig?: string, business = saffron) => {
    const raw = JSON.stringify(body);
    return ctx.app.inject({ method: "POST", url: "/api/v1/ads/conversions", headers: { "content-type": "application/json", "x-vybe-business": business, "x-vybe-signature": sig ?? signPostback(secret, raw) }, payload: raw });
  };

  it("a purchase campaign needs a postback key, then launches", async () => {
    secret = (await req("POST", `/businesses/${saffron}/postback-key`, c.layla)).json().secret;
    const b = (await req("GET", `/businesses/${saffron}/campaign-builder`, c.layla)).json();
    expect(b.goals.find((g: { key: string }) => g.key === "conversions").available).toBe(true);
    await db().update(adCampaigns).set({ status: "paused" }).where(eq(adCampaigns.businessId, saffron));
    const r = await req("POST", `/businesses/${saffron}/campaigns`, c.layla, {
      draft: draft({ name: "Za'atar sales", objective: "conversions", cta: "shop_now", interests: [] }), confirm: { budget: "20", currency: "USD", accepted: true }, requestId: randomUUID(),
    });
    expect(r.statusCode, r.body).toBe(201);
    campaignId = r.json().campaign.id;
    await req("POST", `/admin/ads/${campaignId}/review`, c.mod, { decision: "approve" });
  });

  it("only viewers who were served the ad get a click id, which goes to the merchant", async () => {
    const notServed = (await req("POST", `/ads/${campaignId}/click`, c.maya)).json();
    expect(notServed.clickId).toBeNull();
    const feed = (await req("GET", "/feed?tab=for_you&limit=8", c.ben)).json().data as { sponsored?: { campaignId: string } }[];
    expect(feed.some((x) => x.sponsored?.campaignId === campaignId)).toBe(true);
    const click = (await req("POST", `/ads/${campaignId}/click`, c.ben)).json();
    expect(click.clickId).toMatch(/^vc_[0-9a-f]{24}$/);
    expect(click.destination).toBe(`/p/${productIds[0]}`);
    expect((await req("POST", `/ads/${campaignId}/click`, c.ben)).json().clickId).toBe(click.clickId); // one per day
    clickId = click.clickId;
    const outRes = await req("POST", `/products/${productIds[0]}/outbound`, c.ben, { adClickId: clickId });
    expect(outRes.statusCode, outRes.body).toBe(200);
    const out = outRes.json();
    expect(new URL(out.url).searchParams.get("vybe_adclick")).toBe(clickId);
    const [camp] = await db().select().from(adCampaigns).where(eq(adCampaigns.id, campaignId));
    expect(camp!.clicks).toBe(1);
  });

  it("only signed, in-window purchases count; duplicates and refunds are handled", async () => {
    const purchase = { clickId, orderRef: "SS-1001", event: "purchase", amountMinor: 4_500, currency: "USD", occurredAt: new Date().toISOString() };
    expect((await postback(purchase, "0".repeat(64))).statusCode).toBe(403);
    expect((await postback(purchase, undefined, northwind)).statusCode).toBe(403); // no key for this business
    const a = (await postback(purchase)).json();
    expect(a).toMatchObject({ accepted: true, duplicate: false, campaignId });
    expect((await postback(purchase)).json().duplicate).toBe(true);
    expect((await postback({ ...purchase, orderRef: "SS-1002", currency: "AED" })).json()).toMatchObject({ accepted: false });
    expect((await postback({ ...purchase, orderRef: "SS-1003", occurredAt: new Date(Date.now() - 2 * DAY).toISOString() })).json().reason).toMatch(/before the ad click/);
    await db().update(adClicks).set({ createdAt: new Date(Date.now() - 10 * DAY) }).where(eq(adClicks.clickId, clickId));
    expect((await postback({ ...purchase, orderRef: "SS-1004" })).json().reason).toMatch(/7-day attribution window/);
    await db().update(adClicks).set({ createdAt: new Date(Date.now() - 60_000) }).where(eq(adClicks.clickId, clickId));
    await postback({ ...purchase, orderRef: "SS-1005", amountMinor: 2_000 });
    expect((await postback({ ...purchase, event: "refund", amountMinor: 9_999 })).json()).toMatchObject({ accepted: true, refundedMinor: 4_500 }); // capped at the purchase
    const [camp] = await db().select().from(adCampaigns).where(eq(adCampaigns.id, campaignId));
    expect(camp).toMatchObject({ conversions: 1, conversionValueMinor: 2_000 });
  });

  it("the conversions report shows reported numbers only, with rates held back at low volume", async () => {
    const r = (await req("GET", `/businesses/${saffron}/conversions?days=30`, c.layla)).json();
    expect(r.note).toMatch(/signed postbacks/);
    expect(r.totals.find((t: { currency: string }) => t.currency === "USD")).toMatchObject({ adPurchases: 2, adValueMinor: 6_500, adRefundsMinor: 4_500 });
    const row = r.campaigns.find((x: { id: string }) => x.id === campaignId);
    expect(row).toMatchObject({ conversions: 1, tracksConversions: true });
    expect(row.metrics.conversionRate).toBeNull(); // fewer than 20 clicks
    expect(r.daily).toHaveLength(30);
    expect((await req("GET", `/businesses/${saffron}/conversions`, c.ben)).statusCode).toBe(404);
  });
});

describe("live shopping", () => {
  let id: string;
  it("broadcast types and disclosures are checked when scheduling", async () => {
    const at = new Date(Date.now() + 60_000).toISOString();
    const make = (over: object) => req("POST", `/businesses/${saffron}/live`, c.layla, { title: "Spice market live", scheduledAt: at, ...over });
    expect((await make({ broadcastType: "shopping" })).statusCode).toBe(400);
    expect((await make({ broadcastType: "competition" })).statusCode).toBe(400);
    expect((await make({ broadcastType: "shopping", productIds, disclosures: { paidPartnership: true } })).statusCode).toBe(400);
    const r = await make({ broadcastType: "shopping", productIds, disclosures: { paidPartnership: true, partnerName: "Atlas Spice Co.", giftedProducts: true } });
    expect(r.statusCode, r.body).toBe(201);
    id = r.json().event.id;
    expect(productIds.length).toBeGreaterThanOrEqual(3);
  });

  it("pins up to three products while live, each with a price disclosure", async () => {
    expect((await req("POST", `/live/${id}/start`, c.layla)).statusCode).toBe(200);
    const three = productIds.slice(0, 3);
    expect((await req("PUT", `/live/${id}/pins`, c.ben, { productIds: three })).statusCode).toBe(404);
    expect((await req("PUT", `/live/${id}/pins`, c.layla, { productIds: [...three, randomUUID()] })).statusCode).toBe(400);
    expect((await req("PUT", `/live/${id}/pins`, c.layla, { productIds: [randomUUID()] })).statusCode).toBe(400);
    expect((await req("PUT", `/live/${id}/pins`, c.layla, { productIds: three })).statusCode).toBe(200);
    // The price changes after pinning: the disclosure says so.
    await db().update(productVariants).set({ priceMinor: 99_900 }).where(eq(productVariants.productId, three[0]!));
    const room = (await req("GET", `/live/${id}`, c.ben)).json().event;
    expect(room.pinnedProductIds).toEqual(three);
    expect(room.broadcastLabel).toBe("Live shopping");
    expect(room.disclosures).toEqual(["Paid partnership with Atlas Spice Co.", "Includes gifted products"]);
    expect(room.pins[0].disclosure).toMatch(/Price when pinned: .*; now .*999/);
    expect(room.pins[1].disclosure).toMatch(/Sold by Saffron/);
  });

  it("captions come from the host and are moderated; health never invents numbers", async () => {
    expect((await req("POST", `/live/${id}/captions`, c.ben, { text: "hi" })).statusCode).toBe(404);
    const cap = await req("POST", `/live/${id}/captions`, c.layla, { text: "Welcome! Today: three blends <and> a recipe." });
    expect(cap.statusCode).toBe(201);
    expect((await req("GET", `/live/${id}/captions`, c.ben)).json().data.map((x: { text: string }) => x.text)).toContain("Welcome! Today: three blends <and> a recipe.");
    await req("POST", `/live/${id}/presence`, c.ben, {});
    await req("POST", `/live/${id}/chat`, c.ben, { body: "Love the sumac" });
    const h = (await req("GET", `/live/${id}/health`, c.layla)).json();
    expect(h.provider).toMatchObject({ mock: true, state: "simulated", bitrateKbps: null, framerate: null });
    expect(h.room).toMatchObject({ viewersNow: 1, chatLast5Min: 1, pins: 3 });
    expect((await req("GET", `/live/${id}/health`, c.ben)).statusCode).toBe(404);
  });

  it("product taps are unique per person; the replay has captions, chat and the pin timeline", async () => {
    const tap = () => req("POST", `/live/${id}/products/${productIds[1]}/tap`, c.ben, {});
    await tap(); await tap();
    await req("POST", `/live/${id}/products/${productIds[1]}/tap`, c.maya, {});
    expect((await req("GET", `/live/${id}/replay`, c.ben)).statusCode).toBe(404); // still live
    expect((await req("POST", `/live/${id}/end`, c.layla)).statusCode).toBe(200);
    const r = (await req("GET", `/live/${id}/replay`, c.ben)).json().replay;
    expect(r).toMatchObject({ simulated: true, captionsUrl: `/api/v1/live/${id}/captions.vtt`, disclosures: ["Paid partnership with Atlas Spice Co.", "Includes gifted products"] });
    expect(r.pins).toHaveLength(3);
    expect(r.pins.every((p: { to: number | null }) => p.to !== null)).toBe(true); // closed when the event ended
    expect(r.chat.map((m: { body: string }) => m.body)).toContain("Love the sumac");
    const vtt = await req("GET", `/live/${id}/captions.vtt`, c.ben);
    expect(vtt.headers["content-type"]).toMatch(/text\/vtt/);
    expect(vtt.body).toContain("WEBVTT");
    expect(vtt.body).toContain("three blends &lt;and&gt; a recipe");
    await req("POST", `/live/${id}/products/${productIds[1]}/tap`, c.noor, {});
    const s = (await req("GET", `/live/${id}/summary`, c.layla)).json();
    expect(s.products.find((p: { productId: string }) => p.productId === productIds[1])).toMatchObject({ tapsLive: 2, tapsReplay: 1 });
    expect(s).toMatchObject({ captions: 1, chatMessages: 1, uniqueViewers: 1 });
    expect((await req("GET", `/live/${id}/summary`, c.ben)).statusCode).toBe(404);
    expect((await req("GET", "/live", c.ben)).json().replays.some((x: { id: string }) => x.id === id)).toBe(true);
  });

  it("the business can hide the replay", async () => {
    expect((await req("PATCH", `/live/${id}/replay`, c.ben, { enabled: false })).statusCode).toBe(404);
    expect((await req("PATCH", `/live/${id}/replay`, c.layla, { enabled: false })).json().replayEnabled).toBe(false);
    expect((await req("GET", `/live/${id}/replay`, c.ben)).statusCode).toBe(404);
    const [e] = await db().select().from(liveEvents).where(eq(liveEvents.id, id));
    expect(e!.replayEnabled).toBe(false);
    void users;
  });
});
