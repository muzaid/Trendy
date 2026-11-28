/**
 * Milestone 5 — prize fulfilment, obligations ledger and Winners Center.
 * Covers brief §16.5 items 2–8 (item 1, the launch gate, is in competitions.test.ts).
 */
import {
  auditLogs, businesses, competitionAwards, competitionEntries, competitions, fulfillmentCases, fulfillmentEvents, fulfillmentPrivate, mediaAssets,
  notifications, rewardLiabilityLedger, userProfiles, users, winnerPublications,
} from "@vybe/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadFull } from "../src/modules/competitions/service";
import { signCarrierPayload } from "../src/modules/fulfillment/routes";
import { issueAllCases, issueCase, tickFulfillment } from "../src/modules/fulfillment/service";
import { login, setup, type TestCtx } from "./helpers";

const MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));
const SECRET = "dev-only-carrier-webhook-secret";

let ctx: TestCtx;
const c = {} as Record<"layla" | "omar" | "jake" | "noor" | "ayesha" | "ben" | "mod" | "chloe" | "felix" | "maya", string>;
let saffronId: string, northwindId: string;

beforeAll(async () => {
  ctx = await setup();
  for (const [k, email] of Object.entries({
    layla: "layla@saffronandsalt.example", omar: "omar@saffronandsalt.example", jake: "jake@northwindoutdoor.example", noor: "noor@example.com",
    ayesha: "ayesha@example.com", ben: "ben@example.com", mod: "trust@vybe.example", chloe: "chloe@example.com", felix: "felix@example.com", maya: "maya@example.com",
  })) c[k as keyof typeof c] = (await login(ctx.app, email)).cookie;
  const bs = await ctx.handle.db.select().from(businesses);
  saffronId = bs.find((b) => b.slug === "saffron-and-salt")!.id;
  northwindId = bs.find((b) => b.slug === "northwind-outdoor")!.id;
});
afterAll(async () => { await ctx.close(); });

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const db = () => ctx.handle.db;
const userId = async (email: string) => (await db().select().from(users).where(eq(users.email, email)))[0]!.id;

async function postVideo(cookie: string, caption: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "video", mimeType: "video/mp4", byteSize: MP4.length });
  const id = s.json().asset.id;
  await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": "video/mp4" }, payload: MP4 });
  return (await req("POST", "/videos", cookie, { mediaAssetId: id, caption })).json().video.id as string;
}
async function setTimes(id: string, startOffsetH: number, endOffsetH: number) {
  await db().update(competitions).set({ startAt: new Date(Date.now() + startOffsetH * 3_600_000), endAt: new Date(Date.now() + endOffsetH * 3_600_000) }).where(eq(competitions.id, id));
}
function carrier(payload: object, secret = SECRET) {
  const raw = JSON.stringify(payload);
  return ctx.app.inject({ method: "POST", url: "/api/v1/webhooks/carrier", headers: { "content-type": "application/json", "x-vybe-signature": signCarrierPayload(secret, raw) }, payload: raw });
}

const DRAFT = {
  title: "Fulfilment Kitchen", tagline: "Cook, film, win", description: "Cook something with our spice blend and film the key moment for our judges to score.",
  format: "video_challenge", currency: "AED", startAt: hours(0.05), endAt: hours(72), resultsBy: hours(120),
  judgingMethod: "jury_rubric", rubric: [{ key: "taste", label: "Taste story", weight: 100 }],
  eligibility: { minAge: 18, maxAge: null, countries: ["AE", "PK"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
  entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "fulfilkitchen", requireProductTag: false, newVideosOnly: true, minDurationSec: 1, maxDurationSec: 180, instructions: "Post your dish with #fulfilkitchen.", autoAccept: true },
  prizes: [
    { kind: "rank", rank: 1, title: "Dinner for two", description: "Tasting menu for two.", prizeType: "voucher", value: "200.00", quantity: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, claimWindowDays: 14, shipsTo: null, taxResponsibility: "business", restrictions: "" },
    { kind: "rank", rank: 2, title: "Spice jar", description: "One 200 g jar.", prizeType: "physical", value: "35.00", quantity: 1, fulfillmentMethod: "shipping", deliveryDays: 7, claimWindowDays: 14, shipsTo: ["AE", "PK"], taxResponsibility: "business", restrictions: "" },
  ],
  participantReward: { title: "Dessert voucher", description: "", rewardType: "voucher", completionCriteria: "Your entry is accepted by the team.", unitValue: "5.00", cap: 1, inventoryCommitted: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, redeemWithinDays: 60, terms: "" },
  linkedProductIds: [],
};

describe("new competition: reservation → finalize → claim → deliver → dispute", () => {
  let compId: string;
  let noorEntry: string, ayeshaEntry: string;
  let noorPrizeCase: string, ayeshaCase: string;

  beforeAll(async () => {
    compId = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Fulfilment Kitchen", format: "video_challenge" })).json().competition.id;
    await req("PATCH", `/competitions/${compId}`, c.layla, DRAFT);
    const sub = await req("POST", `/competitions/${compId}/submit`, c.layla, { confirmations: { holdsPrizes: true, legalAuthority: true, rulesAccurate: true } });
    expect(sub.statusCode).toBe(200);
    await setTimes(compId, -0.01, 48);
    await req("GET", `/competitions/${compId}`, c.noor); // clock sync → active
    noorEntry = (await req("POST", `/competitions/${compId}/entries`, c.noor, { videoId: await postVideo(c.noor, "Dish #fulfilkitchen"), acceptRules: true, publicConsent: false })).json().entry.id;
    ayeshaEntry = (await req("POST", `/competitions/${compId}/entries`, c.ayesha, { videoId: await postVideo(c.ayesha, "Mine #fulfilkitchen"), acceptRules: true, publicConsent: true })).json().entry.id;
    await setTimes(compId, -2, -0.01);
    await req("GET", `/competitions/${compId}`, c.layla);
    await req("POST", `/competitions/${compId}/start-judging`, c.layla);
    await req("PUT", `/entries/${noorEntry}/score`, c.layla, { scores: { taste: 9 } });
    await req("PUT", `/entries/${ayeshaEntry}/score`, c.layla, { scores: { taste: 7 } });
    expect((await req("POST", `/competitions/${compId}/finalize`, c.layla, {})).statusCode).toBe(200);
    const cases = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.competitionId, compId));
    noorPrizeCase = cases.find((x) => x.kind === "prize" && x.method === "email_voucher")!.id;
    ayeshaCase = cases.find((x) => x.method === "shipping")!.id;
  });

  it("reserves each prize's quantity at publication and issues one case per award", async () => {
    const ledger = await db().select().from(rewardLiabilityLedger).where(eq(rewardLiabilityLedger.competitionId, compId));
    expect(ledger).toHaveLength(3); // 2 prizes + participant reward
    for (const l of ledger) expect(l).toMatchObject({ reservedQuantity: 1, issuedQuantity: 1 });
    const cases = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.competitionId, compId));
    expect(cases).toHaveLength(3);
    expect(cases.every((x) => x.status === "claim_pending")).toBe(true);
  });

  it("§16.5-2: a prize can't be reserved for more winners than its quantity", async () => {
    const f = (await loadFull(db(), compId))!;
    const prize1 = f.prizes.find((p) => p.rank === 1)!;
    const [extra] = await db().insert(competitionAwards).values({ competitionId: compId, kind: "prize", prizeId: prize1.id, entryId: ayeshaEntry, userId: await userId("omar@saffronandsalt.example") }).returning();
    await expect(issueCase(db(), f, extra!, new Date())).rejects.toThrow(/no reserved quantity/);
    // …and the database itself refuses an over-issue even if application code were bypassed.
    await expect(db().update(rewardLiabilityLedger).set({ issuedQuantity: 2 }).where(eq(rewardLiabilityLedger.prizeId, prize1.id))).rejects.toThrow();
    await db().delete(competitionAwards).where(eq(competitionAwards.id, extra!.id));
  });

  it("§16.5-4: re-running issuance (duplicate job) doesn't create duplicate cases", async () => {
    await issueAllCases(db(), compId, new Date());
    await issueAllCases(db(), compId, new Date());
    expect(await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.competitionId, compId))).toHaveLength(3);
    expect((await req("POST", `/competitions/${compId}/finalize`, c.layla, {})).json()).toEqual({ alreadyFinalized: true });
  });

  it("§16.5-5: only the winner can claim, only the sponsor's fulfilment team can act", async () => {
    expect((await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.noor, { confirmEligible: true })).statusCode).toBe(404); // not your prize
    expect((await req("GET", `/fulfillment/${ayeshaCase}`, c.jake)).statusCode).toBe(404); // another business
    expect((await req("POST", `/fulfillment/${ayeshaCase}/prepare`, c.omar)).statusCode).toBe(403); // content editor lacks fulfillment.manage
    expect((await req("POST", `/fulfillment/${ayeshaCase}/ship`, c.ayesha, { carrier: "DHL", trackingNumber: "TRK-TEST-0001" })).statusCode).toBe(404); // winner isn't a member
    expect((await req("POST", `/fulfillment/${ayeshaCase}/ship`, c.layla, { carrier: "DHL", trackingNumber: "TRK-TEST-0001" })).statusCode).toBe(409); // not claimed yet
  });

  it("claims are validated server-side and claim data is encrypted at rest", async () => {
    expect((await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.ayesha, {})).statusCode).toBe(400); // must confirm eligibility
    const addr = { fullName: "Ayesha Khan", line1: "14 Mall Road", city: "Lahore", postalCode: "54000", country: "US" };
    expect((await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.ayesha, { confirmEligible: true })).statusCode).toBe(400); // address required
    expect((await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.ayesha, { confirmEligible: true, shipping: addr })).statusCode).toBe(400); // not a destination
    const ok = await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.ayesha, { confirmEligible: true, shipping: { ...addr, country: "PK" } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe("claimed");
    expect((await req("POST", `/fulfillment/${ayeshaCase}/claim`, c.ayesha, { confirmEligible: true, shipping: { ...addr, country: "PK" } })).statusCode).toBe(409);

    const [priv] = await db().select().from(fulfillmentPrivate).where(eq(fulfillmentPrivate.caseId, ayeshaCase));
    expect(priv!.ciphertext).not.toContain("Lahore");
    const detail = (await req("GET", `/fulfillment/${ayeshaCase}`, c.layla)).json();
    expect(detail.claim.shipping.city).toBe("Lahore");
    const logs = await db().select().from(auditLogs).where(and(eq(auditLogs.action, "fulfillment.claim_data_viewed"), eq(auditLogs.targetId, ayeshaCase)));
    expect(logs).toHaveLength(1);
    // The sponsor team was notified.
    const layla = await userId("layla@saffronandsalt.example");
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, layla), eq(notifications.dedupeKey, `claimed:${ayeshaCase}`)))).toHaveLength(1);
  });

  it("§16.5-5: delivery can't be marked without evidence", async () => {
    expect((await req("POST", `/fulfillment/${ayeshaCase}/mark-delivered`, c.layla, { note: "Delivered by hand" })).statusCode).toBe(400);
    const [foreign] = await db().select().from(mediaAssets).where(and(eq(mediaAssets.businessId, northwindId), eq(mediaAssets.kind, "image"))).limit(1);
    expect((await req("POST", `/fulfillment/${ayeshaCase}/mark-delivered`, c.layla, { evidenceAssetId: foreign!.id, note: "Delivered by hand" })).statusCode).toBe(400); // not our image
    expect((await req("POST", `/fulfillment/${ayeshaCase}/ship`, c.layla, { carrier: "DHL", trackingNumber: "TRK-TEST-0001" })).json().status).toBe("shipped");
  });

  it("§16.5-4/5: carrier webhooks need a valid signature and replays are ignored", async () => {
    const evt = { eventId: "evt-test-000001", trackingNumber: "TRK-TEST-0001", status: "delivered", occurredAt: new Date().toISOString() };
    expect((await carrier(evt, "wrong-secret")).statusCode).toBe(403);
    const first = await carrier(evt);
    expect(first.json()).toEqual({ duplicate: false, matched: true });
    expect((await carrier(evt)).json()).toEqual({ duplicate: true, matched: false });
    const [cs] = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, ayeshaCase));
    expect(cs).toMatchObject({ status: "delivered", evidenceLevel: "provider_confirmed" });
    expect(await db().select().from(fulfillmentEvents).where(and(eq(fulfillmentEvents.caseId, ayeshaCase), eq(fulfillmentEvents.type, "carrier_delivered")))).toHaveLength(1);
    const [l] = await db().select().from(rewardLiabilityLedger).where(eq(rewardLiabilityLedger.prizeId, cs!.prizeId!));
    expect(l!.fulfilledQuantity).toBe(1);
  });

  it("§16.5-7: a disputed delivery stays open until VYBE reviews it", async () => {
    expect((await req("POST", `/fulfillment/${ayeshaCase}/dispute`, c.ayesha, { reason: "damaged", details: "The jar arrived cracked and the spice spilled." })).json().status).toBe("disputed");
    const [img] = await db().select().from(mediaAssets).where(and(eq(mediaAssets.businessId, saffronId), eq(mediaAssets.kind, "image"))).limit(1);
    // The sponsor can't self-report the dispute away…
    expect((await req("POST", `/fulfillment/${ayeshaCase}/mark-delivered`, c.layla, { evidenceAssetId: img!.id, note: "It was fine when it left" })).statusCode).toBe(409);
    expect((await req("POST", `/fulfillment/${ayeshaCase}/confirm-receipt`, c.ayesha)).statusCode).toBe(409);
    // …only add a response, which leaves it disputed.
    expect((await req("POST", `/fulfillment/${ayeshaCase}/respond`, c.layla, { note: "Packed in bubble wrap; photo attached.", evidenceAssetId: img!.id })).json().status).toBe("disputed");
    // The background job won't auto-close it either.
    await db().update(fulfillmentCases).set({ deliveredAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(fulfillmentCases.id, ayeshaCase));
    await tickFulfillment(db());
    expect((await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, ayeshaCase)))[0]!.status).toBe("disputed");
    const mine = (await req("GET", "/me/rewards", c.ayesha)).json().data.find((x: { id: string }) => x.id === ayeshaCase);
    expect(mine.label).toBe("Under review");

    expect((await req("POST", `/admin/fulfillment/${ayeshaCase}/resolve`, c.layla, { outcome: "delivered_confirmed", note: "Looks fine to me honestly" })).statusCode).toBe(404); // not staff
    const queue = (await req("GET", "/admin/fulfillment?view=disputes", c.mod)).json();
    expect(queue.cases.some((x: { id: string }) => x.id === ayeshaCase)).toBe(true);
    const resolved = await req("POST", `/admin/fulfillment/${ayeshaCase}/resolve`, c.mod, { outcome: "redeliver", note: "Photo shows breakage in transit; sponsor to resend." });
    expect(resolved.json().status).toBe("preparing");
    const [after] = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, ayeshaCase));
    expect(after).toMatchObject({ disputeResolution: "redeliver", evidenceLevel: null });
  });

  it("codes are visible only to the winner; sponsor-issued codes are sponsor-reported until confirmed", async () => {
    expect((await req("POST", `/fulfillment/${noorPrizeCase}/claim`, c.noor, { confirmEligible: true })).json().status).toBe("claimed");
    expect((await req("POST", `/fulfillment/${noorPrizeCase}/issue-code`, c.layla, { code: "DINNER-2FOR1-XYZ", instructions: "Book by phone." })).json().status).toBe("delivered");
    const biz = (await req("GET", `/businesses/${saffronId}/fulfillment`, c.layla)).json();
    const row = biz.cases.find((x: { id: string }) => x.id === noorPrizeCase);
    expect(row.label).toBe("Delivered (sponsor-reported)");
    expect(JSON.stringify(biz)).not.toContain("DINNER-2FOR1-XYZ");
    expect(JSON.stringify((await req("GET", `/fulfillment/${noorPrizeCase}`, c.layla)).json())).not.toContain("DINNER-2FOR1-XYZ");
    const mine = (await req("GET", "/me/rewards", c.noor)).json().data.find((x: { id: string }) => x.id === noorPrizeCase);
    expect(mine.mine.code).toBe("DINNER-2FOR1-XYZ");
    expect((await req("POST", `/fulfillment/${noorPrizeCase}/confirm-receipt`, c.noor)).json().status).toBe("closed");
    const [cs] = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, noorPrizeCase));
    expect(cs!.evidenceLevel).toBe("winner_confirmed");
  });
});

describe("§16.5-3: claim expiry passes the prize to the next eligible entrant (seeded Trail Story)", () => {
  it("expires an unclaimed prize and awards the alternate exactly once", async () => {
    const [trail] = await db().select().from(competitions).where(eq(competitions.title, "Trail Story Challenge"));
    const cases = await db().select().from(fulfillmentCases).where(and(eq(fulfillmentCases.competitionId, trail!.id), eq(fulfillmentCases.kind, "prize")));
    const pending = cases.find((x) => x.status === "claim_pending")!;
    const prizeWinners = new Set(cases.map((x) => x.winnerUserId));
    await db().update(fulfillmentCases).set({ claimDeadline: new Date(Date.now() - 60_000) }).where(eq(fulfillmentCases.id, pending.id));

    await tickFulfillment(db());
    await tickFulfillment(db()); // duplicate run
    const [expired] = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, pending.id));
    expect(expired!.status).toBe("expired");
    const [award] = await db().select().from(competitionAwards).where(eq(competitionAwards.id, pending.awardId));
    expect(award!.status).toBe("expired");
    const alternates = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.replacesCaseId, pending.id));
    expect(alternates).toHaveLength(1);
    expect(prizeWinners.has(alternates[0]!.winnerUserId)).toBe(false); // the next-ranked entrant, not an existing winner
    expect(alternates[0]!.status).toBe("claim_pending");
    const [l] = await db().select().from(rewardLiabilityLedger).where(eq(rewardLiabilityLedger.prizeId, pending.prizeId!));
    expect(l).toMatchObject({ reservedQuantity: 1, issuedQuantity: 1, expiredQuantity: 1 });
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, pending.winnerUserId), eq(notifications.type, "prize.expired")))).toHaveLength(1);
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, alternates[0]!.winnerUserId), eq(notifications.dedupeKey, `awarded:${alternates[0]!.id}`)))).toHaveLength(1);
  });
});

describe("§16.5-6: winner privacy in the Winners Center", () => {
  it("lists only consenting winners, in every view and in search", async () => {
    const all = (await req("GET", "/winners")).json().data as { id: string; displayName: string; location: { countryCode: string } | null }[];
    expect(all.length).toBeGreaterThan(0);
    const pubs = await db().select().from(winnerPublications).where(inArray(winnerPublications.id, all.map((w) => w.id)));
    expect(pubs.every((p) => p.consent)).toBe(true);
    const [mayaProfile] = await db().select().from(userProfiles).where(eq(userProfiles.userId, await userId("maya@example.com")));
    const mayaPub = (await db().select().from(winnerPublications).where(eq(winnerPublications.userId, mayaProfile!.userId)))[0];
    if (mayaPub) {
      expect(mayaPub.consent).toBe(false); // seeded: maya didn't consent
      expect(all.some((w) => w.id === mayaPub.id)).toBe(false);
      expect((await req("GET", `/winners?q=${encodeURIComponent(mayaProfile!.displayName.split(" ")[0]!)}`)).json().data.some((w: { id: string }) => w.id === mayaPub.id)).toBe(false);
      expect((await req("GET", `/winners?scope=country&country=${mayaPub.countryCode}`)).json().data.some((w: { id: string }) => w.id === mayaPub.id)).toBe(false);
    }
  });

  it("honours the winner's chosen location level", async () => {
    const regionPub = (await db().select().from(winnerPublications).where(and(eq(winnerPublications.locationLevel, "region"), eq(winnerPublications.consent, true))))[0]!;
    const inRegion = (await req("GET", `/winners?scope=region&region=${regionPub.regionId}`)).json().data;
    expect(inRegion.map((w: { id: string }) => w.id)).toContain(regionPub.id);

    // The winner switches to "don't show my location": they stay worldwide (no location) but leave country/region views.
    const owner = (await db().select().from(users).where(eq(users.id, regionPub.userId)))[0]!;
    const cookie = (await login(ctx.app, owner.email)).cookie;
    expect((await req("PATCH", `/me/winner-publications/${regionPub.id}`, c.layla, { consent: true, locationLevel: "none", mediaPermission: false })).statusCode).toBe(404); // not theirs
    expect((await req("PATCH", `/me/winner-publications/${regionPub.id}`, cookie, { consent: true, locationLevel: "none", mediaPermission: false })).statusCode).toBe(200);
    const world = (await req("GET", "/winners")).json().data.find((w: { id: string }) => w.id === regionPub.id);
    expect(world.location).toBeNull();
    expect(world.video).toBeNull();
    expect((await req("GET", `/winners?scope=country&country=${regionPub.countryCode}`)).json().data.some((w: { id: string }) => w.id === regionPub.id)).toBe(false);
    expect((await req("GET", `/winners?scope=region&region=${regionPub.regionId}`)).json().data.some((w: { id: string }) => w.id === regionPub.id)).toBe(false);

    // Withdrawing consent removes them entirely.
    await req("PATCH", `/me/winner-publications/${regionPub.id}`, cookie, { consent: false, locationLevel: "none", mediaPermission: false });
    expect((await req("GET", "/winners")).json().data.some((w: { id: string }) => w.id === regionPub.id)).toBe(false);
    const stats = (await req("GET", "/winners/stats")).json();
    expect(stats.winners).toBe((await req("GET", "/winners?limit=48")).json().data.length);
  });
});

describe("§16.5-8: overdue fulfilment escalates", () => {
  it("notifies sponsor, operations and winner, shows on the dashboard, and freezes new competitions", async () => {
    const [shipped] = await db().select().from(fulfillmentCases).where(and(eq(fulfillmentCases.businessId, northwindId), eq(fulfillmentCases.status, "shipped")));
    await db().update(fulfillmentCases).set({ dueAt: new Date(Date.now() - 20 * 86_400_000), overdueSince: null }).where(eq(fulfillmentCases.id, shipped!.id));
    await tickFulfillment(db());
    await tickFulfillment(db()); // idempotent notifications

    const jake = await userId("jake@northwindoutdoor.example");
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, jake), eq(notifications.dedupeKey, `overdue:${shipped!.id}`)))).toHaveLength(1);
    expect(await db().select().from(notifications).where(and(eq(notifications.userId, shipped!.winnerUserId), eq(notifications.dedupeKey, `delayed:${shipped!.id}`)))).toHaveLength(1);
    expect((await req("GET", "/admin/fulfillment?view=overdue", c.mod)).json().cases.some((x: { id: string }) => x.id === shipped!.id)).toBe(true);

    const dash = (await req("GET", `/businesses/${northwindId}/fulfillment`, c.jake)).json();
    expect(dash.cases.find((x: { id: string }) => x.id === shipped!.id).overdue).toBe(true);
    // Seed already has one overdue reward → two unresolved overdue → policy freeze.
    expect(dash.frozen).not.toBeNull();
    const create = await req("POST", `/businesses/${northwindId}/competitions`, c.jake, { title: "Winter trails", format: "video_challenge" });
    expect(create.statusCode).toBe(403);
    expect((await req("GET", "/admin/fulfillment?view=frozen", c.mod)).json().businesses.some((b: { id: string }) => b.id === northwindId)).toBe(true);

    // Staff can lift the freeze after review (audited).
    expect((await req("POST", `/admin/businesses/${northwindId}/unfreeze`, c.mod, { note: "Sponsor shared courier receipts; monitoring." })).statusCode).toBe(200);
    expect((await req("POST", `/businesses/${northwindId}/competitions`, c.jake, { title: "Winter trails", format: "video_challenge" })).statusCode).toBe(201);
    expect(await db().select().from(auditLogs).where(and(eq(auditLogs.action, "business.competitions_unfrozen"), eq(auditLogs.targetId, northwindId)))).toHaveLength(1);
  });
});

describe("notifications", () => {
  it("are private to their owner and can be marked read", async () => {
    const list = (await req("GET", "/me/notifications", c.ayesha)).json();
    expect(list.data.length).toBeGreaterThan(0);
    const unread = (await req("GET", "/me/notifications/unread-count", c.ayesha)).json().count;
    expect(unread).toBeGreaterThan(0);
    expect((await req("POST", `/me/notifications/${list.data[0].id}/read`, c.noor)).statusCode).toBe(404); // someone else's
    await req("POST", "/me/notifications/read-all", c.ayesha);
    expect((await req("GET", "/me/notifications/unread-count", c.ayesha)).json().count).toBe(0);
    expect((await req("GET", "/me/notifications")).statusCode).toBe(401);
  });

  it("seed has a consistent obligations ledger", async () => {
    const rows = await db().select().from(rewardLiabilityLedger).where(isNotNull(rewardLiabilityLedger.id));
    for (const r of rows) expect(r.issuedQuantity).toBeLessThanOrEqual(r.reservedQuantity);
    void competitionEntries;
  });
});
