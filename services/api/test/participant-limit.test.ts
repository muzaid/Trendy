/**
 * Participant limits: a competition can cap how many people take part. Places are first come, first served; people who
 * already hold a place keep it; withdrawn or rejected entries free the place. The sponsor's team or VYBE staff can change
 * the limit while the competition runs, but never below the people already taking part.
 */
import { businesses, competitions } from "@vybe/db";
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

const MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));

let ctx: TestCtx;
const c = {} as Record<"layla" | "omar" | "noor" | "ayesha" | "fatima" | "ben" | "mod", string>;
let saffronId: string;
let id: string;

type Method = "GET" | "POST" | "PUT" | "PATCH";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

const entryRules = { maxEntriesPerPerson: 2, requiredHashtag: "limitedplaces", requireProductTag: false, newVideosOnly: true, minDurationSec: 1, maxDurationSec: 180, instructions: "Post your dish with #limitedplaces.", autoAccept: false };
const draft = (maxParticipants: number | null) => ({
  title: "Limited Places Cook-off", tagline: "Only a few spots", description: "Cook something with our spice blend and film the key moment for our judges to score.",
  format: "video_challenge", currency: "AED", startAt: hours(0.05), endAt: hours(72), resultsBy: hours(120),
  judgingMethod: "jury_rubric", rubric: [{ key: "taste", label: "Taste story", weight: 100 }],
  eligibility: { minAge: 18, maxAge: null, countries: ["AE", "PK"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
  entryRules: { ...entryRules, maxParticipants },
  prizes: [
    { kind: "rank", rank: 1, title: "Dinner for two", description: "Tasting menu for two.", prizeType: "voucher", value: "200.00", quantity: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, claimWindowDays: 14, shipsTo: null, taxResponsibility: "business", restrictions: "" },
    { kind: "rank", rank: 2, title: "Spice jar", description: "One 200 g jar.", prizeType: "physical", value: "35.00", quantity: 1, fulfillmentMethod: "shipping", deliveryDays: 7, claimWindowDays: 14, shipsTo: ["AE", "PK"], taxResponsibility: "business", restrictions: "" },
  ],
  participantReward: null, linkedProductIds: [],
});

async function postVideo(cookie: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "video", mimeType: "video/mp4", byteSize: MP4.length });
  const asset = s.json().asset.id;
  await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${asset}`, headers: { cookie, "content-type": "video/mp4" }, payload: MP4 });
  return (await req("POST", "/videos", cookie, { mediaAssetId: asset, caption: "My dish #limitedplaces" })).json().video.id as string;
}
const enter = async (who: string) => req("POST", `/competitions/${id}/entries`, who, { videoId: await postVideo(who), acceptRules: true, publicConsent: true });
const places = async (who?: string) => (await req("GET", `/competitions/${id}`, who)).json().competition.places;

beforeAll(async () => {
  ctx = await setup();
  for (const [k, email] of Object.entries({
    layla: "layla@saffronandsalt.example", omar: "omar@saffronandsalt.example", noor: "noor@example.com", ayesha: "ayesha@example.com",
    fatima: "fatima@example.com", ben: "ben@example.com", mod: "trust@vybe.example",
  })) c[k as keyof typeof c] = (await login(ctx.app, email)).cookie;
  saffronId = (await ctx.handle.db.select().from(businesses).where(eq(businesses.slug, "saffron-and-salt")))[0]!.id;
});
afterAll(async () => { await ctx.close(); });

describe("participant limit", () => {
  it("must leave room for every prize before launch", async () => {
    id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Limited Places Cook-off", format: "video_challenge" })).json().competition.id;
    const tooLow = (await req("PATCH", `/competitions/${id}`, c.layla, draft(1))).json();
    expect(tooLow.launch.issues.map((i: { code: string }) => i.code)).toContain("entry.max_participants");
    const ok = (await req("PATCH", `/competitions/${id}`, c.layla, draft(2))).json();
    expect(ok.draft.entryRules.maxParticipants).toBe(2);
    expect(ok.launch.ready).toBe(true);
    expect((await req("POST", `/competitions/${id}/submit`, c.layla, { confirmations: { holdsPrizes: true, legalAuthority: true, rulesAccurate: true } })).statusCode).toBeLessThan(300);
    await ctx.handle.db.update(competitions).set({ startAt: new Date(Date.now() - 60_000) }).where(eq(competitions.id, id));
  });

  it("shows places left on the competition and in the list", async () => {
    const d = (await req("GET", `/competitions/${id}`, c.noor)).json();
    expect(d.competition.status).toBe("active");
    expect(d.competition.places).toEqual({ limit: 2, taken: 0, left: 2, full: false });
    expect(d.competition.officialRules.join(" ")).toMatch(/Limited to 2 participants/);
    const list = (await req("GET", "/competitions?status=active")).json().data as { id: string; places: unknown }[];
    expect(list.find((x) => x.id === id)!.places).toEqual({ limit: 2, taken: 0, left: 2, full: false });
  });

  it("gives places to the first people to enter, then stops new participants", async () => {
    expect((await enter(c.noor)).statusCode).toBe(201);
    expect(await places()).toMatchObject({ taken: 1, left: 1, full: false });
    expect((await enter(c.ayesha)).statusCode).toBe(201);
    expect(await places()).toEqual({ limit: 2, taken: 2, left: 0, full: true });

    const fatimaView = (await req("GET", `/competitions/${id}`, c.fatima)).json().viewer;
    expect(fatimaView.eligibility.eligible).toBe(false);
    expect(fatimaView.eligibility.reasons.map((r: { code: string }) => r.code)).toContain("full");
    const refused = await enter(c.fatima);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.message).toMatch(/All 2 places have been taken/);

    // Someone who already holds a place can still add their second entry.
    expect((await enter(c.noor)).statusCode).toBe(201);
    expect(await places()).toMatchObject({ taken: 2, full: true });
  });

  it("lets the sponsor's team raise the limit, never below the people taking part", async () => {
    const belowPrizes = await req("PUT", `/competitions/${id}/participant-limit`, c.layla, { maxParticipants: 1 });
    expect(belowPrizes.statusCode).toBe(400);
    expect(belowPrizes.json().error.message).toMatch(/Allow at least 2 participants/);
    expect((await req("PUT", `/competitions/${id}/participant-limit`, c.omar, { maxParticipants: 5 })).statusCode).toBe(403); // no campaign permission
    expect([403, 404]).toContain((await req("PUT", `/competitions/${id}/participant-limit`, c.ben, { maxParticipants: 5 })).statusCode);

    const before = (await req("GET", `/competitions/${id}`)).json().competition.rulesVersion as number;
    const raised = await req("PUT", `/competitions/${id}/participant-limit`, c.layla, { maxParticipants: 3 });
    expect(raised.statusCode).toBe(200);
    expect(raised.json()).toMatchObject({ maxParticipants: 3, places: { limit: 3, taken: 2, left: 1 }, rulesVersion: before + 1 });
    const d = (await req("GET", `/competitions/${id}`)).json().competition;
    expect(d.rulesVersion).toBe(before + 1);
    expect(d.officialRules.join(" ")).toMatch(/Limited to 3 participants/);

    expect((await enter(c.fatima)).statusCode).toBe(201);
    expect(await places()).toMatchObject({ taken: 3, full: true });

    const belowPeople = await req("PUT", `/competitions/${id}/participant-limit`, c.layla, { maxParticipants: 2 });
    expect(belowPeople.statusCode).toBe(409);
    expect(belowPeople.json().error.message).toMatch(/3 people are already taking part/);
  });

  it("frees a place when someone withdraws", async () => {
    const mine = (await req("GET", `/competitions/${id}`, c.ayesha)).json().viewer.entries as { id: string }[];
    expect((await req("POST", `/entries/${mine[0]!.id}/withdraw`, c.ayesha)).statusCode).toBe(200);
    expect(await places()).toMatchObject({ taken: 2, left: 1, full: false });
  });

  it("lets VYBE staff change or remove the limit, and lists it for them", async () => {
    const live = (await req("GET", "/admin/competitions?status=live", c.mod)).json().data as { id: string; places: { limit: number } | null }[];
    expect(live.find((x) => x.id === id)!.places).toMatchObject({ limit: 3 });
    expect((await req("PUT", `/competitions/${id}/participant-limit`, c.mod, { maxParticipants: null, reason: "Sponsor asked to open it up" })).statusCode).toBe(200);
    expect(await places()).toBeNull();
    const d = (await req("GET", `/competitions/${id}`)).json().competition;
    expect(d.entryRules.maxParticipants).toBeNull();
    expect(d.officialRules.join(" ")).not.toMatch(/Limited to/);
  });
});
