import { businesses, competitionAwards, competitionEntries, competitions } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

const MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));
const JPG = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/product-zaatar-blend.jpg"));

let ctx: TestCtx;
const c = {} as Record<"layla" | "omar" | "jake" | "noor" | "ayesha" | "ben" | "tom" | "mod" | "sofia", string>;
let saffronId: string;

beforeAll(async () => {
  ctx = await setup();
  for (const [k, email] of Object.entries({
    layla: "layla@saffronandsalt.example", omar: "omar@saffronandsalt.example", jake: "jake@northwindoutdoor.example",
    noor: "noor@example.com", ayesha: "ayesha@example.com", ben: "ben@example.com", tom: "tom@example.com", mod: "trust@vybe.example", sofia: "sofia@example.com",
  })) c[k as keyof typeof c] = (await login(ctx.app, email)).cookie;
  saffronId = (await ctx.handle.db.select().from(businesses).where(eq(businesses.slug, "saffron-and-salt")))[0]!.id;
});
afterAll(async () => { await ctx.close(); });

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

function draft(over: Record<string, unknown> = {}) {
  return {
    title: "Test Kitchen Challenge", tagline: "Cook, film, win", description: "Cook something with our spice blend and film the key moment for our judges to score.",
    format: "video_challenge", currency: "AED", startAt: hours(0.05), endAt: hours(72), resultsBy: hours(120),
    judgingMethod: "jury_rubric", rubric: [{ key: "taste", label: "Taste story", weight: 70 }, { key: "craft", label: "Craft", weight: 30 }],
    eligibility: { minAge: 18, maxAge: null, countries: ["AE", "PK"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
    entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "testkitchen", requireProductTag: false, newVideosOnly: true, minDurationSec: 1, maxDurationSec: 180, instructions: "Post your dish with #testkitchen.", autoAccept: false },
    prizes: [
      { kind: "rank", rank: 1, title: "Dinner for two", description: "Tasting menu for two.", prizeType: "voucher", value: "200.00", quantity: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, claimWindowDays: 14, shipsTo: null, taxResponsibility: "business", restrictions: "" },
      { kind: "rank", rank: 2, title: "Spice jar", description: "One 200 g jar.", prizeType: "physical", value: "35.00", quantity: 1, fulfillmentMethod: "shipping", deliveryDays: 7, claimWindowDays: 14, shipsTo: ["AE", "PK"], taxResponsibility: "business", restrictions: "" },
    ],
    participantReward: { title: "Dessert voucher", description: "", rewardType: "voucher", completionCriteria: "Your entry is accepted by the team.", unitValue: "5.00", cap: 1, inventoryCommitted: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, redeemWithinDays: 60, terms: "" },
    linkedProductIds: [],
    ...over,
  };
}

const confirmations = { confirmations: { holdsPrizes: true, legalAuthority: true, rulesAccurate: true } };

async function postVideo(cookie: string, caption: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "video", mimeType: "video/mp4", byteSize: MP4.length });
  const id = s.json().asset.id;
  await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": "video/mp4" }, payload: MP4 });
  const v = await req("POST", "/videos", cookie, { mediaAssetId: id, caption });
  return v.json().video.id as string;
}

async function setTimes(id: string, startOffsetH: number, endOffsetH: number) {
  await ctx.handle.db.update(competitions).set({ startAt: new Date(Date.now() + startOffsetH * 3_600_000), endAt: new Date(Date.now() + endOffsetH * 3_600_000) }).where(eq(competitions.id, id));
}

describe("competition builder & launch gate", () => {
  it("only campaign managers of the business can create and edit", async () => {
    expect((await req("POST", `/businesses/${saffronId}/competitions`, c.omar, { title: "Nope nope", format: "video_challenge" })).statusCode).toBe(403);
    expect((await req("POST", `/businesses/${saffronId}/competitions`, c.jake, { title: "Nope nope", format: "video_challenge" })).statusCode).toBe(404);
  });

  it("blocks publication until prizes, assurance and reward funding are complete", async () => {
    const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Incomplete", format: "video_challenge" })).json().competition.id;
    const bare = await req("PATCH", `/competitions/${id}`, c.layla, { description: "Too short" });
    expect(bare.json().launch.ready).toBe(false);
    const codes = bare.json().launch.issues.map((i: { code: string }) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["schedule.start_missing", "prizes.none", "content.description"]));
    expect((await req("POST", `/competitions/${id}/submit`, c.layla, confirmations)).statusCode).toBe(400);

    // Reward cap not covered by inventory
    const short = await req("PATCH", `/competitions/${id}`, c.layla, draft({ participantReward: { ...draft().participantReward, cap: 50, inventoryCommitted: 10 } }));
    expect(short.json().launch.issues.map((i: { code: string }) => i.code)).toContain("reward.inventory_short");
    // Confirmations are mandatory
    await req("PATCH", `/competitions/${id}`, c.layla, draft());
    expect((await req("POST", `/competitions/${id}/submit`, c.layla, { confirmations: { holdsPrizes: true, legalAuthority: false, rulesAccurate: true } })).statusCode).toBe(400);
  });

  it("low-risk competitions publish directly and rules lock with a version", async () => {
    const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Low risk", format: "video_challenge" })).json().competition.id;
    const p = await req("PATCH", `/competitions/${id}`, c.layla, draft());
    expect(p.json().launch.ready).toBe(true);
    expect(p.json().launch.requiresReview).toBe(false);
    const s = await req("POST", `/competitions/${id}/submit`, c.layla, confirmations);
    expect(s.statusCode).toBe(200);
    expect(s.json()).toEqual({ status: "scheduled", version: 1 });
    expect((await req("PATCH", `/competitions/${id}`, c.layla, { title: "Changed after publish" })).statusCode).toBe(409);
    const pub = (await req("GET", `/competitions/${id}`)).json().competition;
    expect(pub.rulesVersion).toBe(1);
    expect(pub.officialRules.join(" ")).toMatch(/first 1 qualifying entrants/);
    expect(pub.prizes[0].assurance).toBe("declared");
  });

  it("medium/high-value prizes need evidence and staff review before going live", async () => {
    const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Big prize", format: "video_challenge" })).json().competition.id;
    const big = draft({ prizes: [{ ...draft().prizes[0], title: "Chef's table", prizeType: "experience", value: "4000.00", fulfillmentMethod: "in_person" }] });
    const p = await req("PATCH", `/competitions/${id}`, c.layla, big);
    expect(p.json().launch.issues.map((i: { code: string }) => i.code)).toContain("assurance.evidence_missing");
    const prizeId = p.json().prizes[0].id;

    // Upload evidence image for the business, attach it
    const s = await req("POST", "/media/upload-sessions", c.layla, { kind: "image", mimeType: "image/jpeg", byteSize: JPG.length, businessId: saffronId });
    const assetId = s.json().asset.id;
    await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${assetId}`, headers: { cookie: c.layla, "content-type": "image/jpeg" }, payload: JPG });
    expect((await req("POST", `/competitions/${id}/evidence`, c.layla, { prizeId, mediaAssetId: assetId, evidenceType: "invoice", note: "Booking confirmation" })).statusCode).toBe(201);

    const sub = await req("POST", `/competitions/${id}/submit`, c.layla, confirmations);
    expect(sub.json().status).toBe("review_pending");
    expect((await req("GET", `/competitions/${id}`)).statusCode).toBe(404); // not public while in review

    // Admin queue: staff only
    expect((await req("GET", "/admin/competitions", c.layla)).statusCode).toBe(404);
    const queue = (await req("GET", "/admin/competitions", c.mod)).json().data;
    const item = queue.find((q: { id: string }) => q.id === id);
    expect(item.evidence).toHaveLength(1);
    expect((await ctx.app.inject({ method: "GET", url: item.evidence[0].url, headers: { cookie: c.mod } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url: item.evidence[0].url, headers: { cookie: c.sofia } })).statusCode).toBe(404);

    // Reject needs a note → back to draft with prize rejected; then approve after new evidence
    expect((await req("POST", `/admin/competitions/${id}/review`, c.mod, { decision: "reject", note: "x" })).statusCode).toBe(400);
    expect((await req("POST", `/admin/competitions/${id}/review`, c.mod, { decision: "reject", note: "Invoice is unreadable, please re-upload.", rejectTargets: [prizeId] })).json().status).toBe("draft");
    const after = (await req("GET", `/competitions/${id}/manage`, c.layla)).json();
    expect(after.prizes[0].assuranceStatus).toBe("rejected");
    expect(after.competition.reviewNote).toMatch(/unreadable/);
    await req("POST", `/competitions/${id}/evidence`, c.layla, { prizeId, mediaAssetId: assetId, evidenceType: "invoice", note: "Clearer copy" });
    expect((await req("POST", `/competitions/${id}/submit`, c.layla, confirmations)).json().status).toBe("review_pending");
    expect((await req("POST", `/admin/competitions/${id}/review`, c.mod, { decision: "approve", note: "Invoice verified" })).json().status).toBe("scheduled");
    const pub = (await req("GET", `/competitions/${id}`)).json().competition;
    expect(pub.prizes[0].assurance).toBe("verified");
  });
});

describe("participant journey: enter → review → judge → finalize", () => {
  let id: string;
  let noorEntry: string, ayeshaEntry: string;

  beforeAll(async () => {
    id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Journey", format: "video_challenge" })).json().competition.id;
    await req("PATCH", `/competitions/${id}`, c.layla, draft());
    await req("POST", `/competitions/${id}/submit`, c.layla, confirmations);
    await setTimes(id, -0.01, 48); // opens now
  });

  it("opens on schedule and shows eligibility to the viewer", async () => {
    const d = (await req("GET", `/competitions/${id}`, c.noor)).json();
    expect(d.competition.status).toBe("active");
    expect(d.viewer.eligibility.eligible).toBe(true);
    const benView = (await req("GET", `/competitions/${id}`, c.ben)).json(); // US resident
    expect(benView.viewer.eligibility.reasons[0].code).toBe("country");
  });

  it("validates entries server-side", async () => {
    const noorVideo = await postVideo(c.noor, "My dish #testkitchen");
    const untagged = await postVideo(c.noor, "No hashtag here");
    const ayeshaVideo = await postVideo(c.ayesha, "Lahore version #testkitchen");

    expect((await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: untagged, acceptRules: true })).statusCode).toBe(400); // hashtag
    expect((await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: ayeshaVideo, acceptRules: true })).statusCode).toBe(400); // not owner
    expect((await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: noorVideo })).statusCode).toBe(400); // must accept rules
    const ok = await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: noorVideo, acceptRules: true, publicConsent: false });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().entry).toMatchObject({ status: "submitted", rulesVersion: 1 });
    noorEntry = ok.json().entry.id;
    expect((await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: noorVideo, acceptRules: true })).statusCode).toBe(403); // entry limit (1)

    const benVideo = await postVideo(c.ben, "Trying #testkitchen");
    expect((await req("POST", `/competitions/${id}/entries`, c.ben, { videoId: benVideo, acceptRules: true })).statusCode).toBe(403); // country
    const omarVideo = await postVideo(c.omar, "Team #testkitchen");
    expect((await req("POST", `/competitions/${id}/entries`, c.omar, { videoId: omarVideo, acceptRules: true })).statusCode).toBe(403); // team member

    const a = await req("POST", `/competitions/${id}/entries`, c.ayesha, { videoId: ayeshaVideo, acceptRules: true, publicConsent: true });
    ayeshaEntry = a.json().entry.id;
    const [row] = await ctx.handle.db.select().from(competitionEntries).where(eq(competitionEntries.id, ayeshaEntry));
    expect(row!.eligibilitySnapshot).toMatchObject({ country: "PK" });
  });

  it("business reviews entries; rejection needs a reason", async () => {
    expect((await req("POST", `/entries/${noorEntry}/review`, c.jake, { decision: "accept" })).statusCode).toBe(404);
    expect((await req("POST", `/entries/${noorEntry}/review`, c.layla, { decision: "reject" })).statusCode).toBe(400);
    expect((await req("POST", `/entries/${noorEntry}/review`, c.layla, { decision: "accept" })).json().status).toBe("accepted");
    expect((await req("POST", `/entries/${ayeshaEntry}/review`, c.layla, { decision: "accept" })).json().status).toBe("accepted");
  });

  it("closes on schedule, freezes metrics, and judging needs every entry reviewed", async () => {
    await setTimes(id, -2, -0.01);
    expect((await req("POST", `/competitions/${id}/entries`, c.noor, { videoId: "00000000-0000-4000-8000-000000000000", acceptRules: true })).statusCode).toBe(409);
    const [e] = await ctx.handle.db.select().from(competitionEntries).where(eq(competitionEntries.id, noorEntry));
    expect(e!.metricSnapshot).not.toBeNull();
    expect((await req("PUT", `/entries/${noorEntry}/score`, c.layla, { scores: { taste: 8, craft: 8 } })).statusCode).toBe(409); // not judging yet
    expect((await req("POST", `/competitions/${id}/start-judging`, c.layla)).json().status).toBe("judging");
  });

  it("scoring requires the judge permission and every criterion", async () => {
    expect((await req("PUT", `/entries/${noorEntry}/score`, c.omar, { scores: { taste: 8, craft: 8 } })).statusCode).toBe(403);
    expect((await req("PUT", `/entries/${noorEntry}/score`, c.layla, { scores: { taste: 8 } })).statusCode).toBe(400);
    expect((await req("POST", `/competitions/${id}/finalize`, c.layla, {})).statusCode).toBe(409); // unscored entries
    await req("PUT", `/entries/${noorEntry}/score`, c.layla, { scores: { taste: 9, craft: 7 } }); // 84
    await req("PUT", `/entries/${ayeshaEntry}/score`, c.layla, { scores: { taste: 6, craft: 10 } }); // 72
  });

  it("finalizes deterministically and idempotently, honouring the reward cap", async () => {
    const first = await req("POST", `/competitions/${id}/finalize`, c.layla, {});
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ alreadyFinalized: false, ranked: 2, prizesAwarded: 2, rewardsIssued: 1, overCap: 1 });
    const again = await req("POST", `/competitions/${id}/finalize`, c.layla, {});
    expect(again.json()).toEqual({ alreadyFinalized: true });
    const awards = await ctx.handle.db.select().from(competitionAwards).where(eq(competitionAwards.competitionId, id));
    expect(awards.filter((a) => a.kind === "prize")).toHaveLength(2);
    expect(awards.filter((a) => a.kind === "participant_reward")).toHaveLength(1);
    // The cap went to the earliest accepted entrant (noor submitted first)
    const reward = awards.find((a) => a.kind === "participant_reward")!;
    expect(reward.entryId).toBe(noorEntry);
  });

  it("publishes results without naming winners who didn't consent", async () => {
    const r = (await req("GET", `/competitions/${id}/results`)).json();
    expect(r.finalized).toBe(true);
    expect(r.winners[0].rank).toBe(1);
    expect(r.winners[0].winner).toBeNull(); // noor won 1st but didn't consent
    expect(r.winners[0].video).toBeNull();
    expect(r.winners[1].winner.handle).toBe("ayesha.styles");
    const mine = (await req("GET", `/competitions/${id}/results`, c.noor)).json();
    expect(mine.winners[0].isYou).toBe(true);
  });

  it("entrants see their outcome in My entries", async () => {
    const { data } = (await req("GET", "/me/entries", c.noor)).json();
    const e = data.find((x: { competition: { id: string } }) => x.competition.id === id);
    expect(e.rank).toBe(1);
    expect(e.awards.map((a: { kind: string }) => a.kind).sort()).toEqual(["participant_reward", "prize"]);
  });
});

describe("public surfaces & seed", () => {
  it("lists only published competitions", async () => {
    const all = (await req("GET", "/competitions?status=all")).json().data;
    const titles = all.map((x: { title: string }) => x.title);
    expect(titles).toEqual(expect.arrayContaining(["The Spice Challenge", "Trail Story Challenge", "Cosy Village Speed-Build"]));
    expect(titles).not.toContain("Handloom Story Awards"); // in review
    expect(titles).not.toContain("Glow Routine Review"); // draft
  });

  it("seeded finalized competition exposes awards consistent with the frozen metric", async () => {
    const trail = (await req("GET", "/competitions?status=ended")).json().data.find((x: { title: string }) => x.title === "Trail Story Challenge");
    const r = (await req("GET", `/competitions/${trail.id}/results`)).json();
    expect(r.winners).toHaveLength(3);
    expect(Number(r.winners[0].score)).toBeGreaterThanOrEqual(Number(r.winners[1].score));
    expect(r.participantRewards).toBe(4);
  });

  it("Competitions feed tab shows accepted entries of live competitions", async () => {
    const { data } = (await req("GET", "/feed?tab=competitions&limit=20")).json();
    expect(data.length).toBeGreaterThan(0);
    // Every item says which competition it was entered in, so the card can label it.
    for (const v of data) expect(v.competition).toMatchObject({ id: expect.any(String), title: expect.any(String), business: { name: expect.any(String) } });
    // Elsewhere, only entries are labelled: anything not on this tab is either an ordinary video or an entry in a finished competition.
    const trending = (await req("GET", "/feed?tab=trending&limit=20")).json().data as { id: string; competition: { status: string } | null }[];
    const entryIds = new Set(data.map((v: { id: string }) => v.id));
    const others = trending.filter((t) => !entryIds.has(t.id));
    expect(others.some((v) => v.competition === null)).toBe(true);
    for (const v of others) if (v.competition) expect(v.competition.status).toBe("finalized");
  });

  it("minors can't enter 18+ competitions", async () => {
    const spice = (await req("GET", "/competitions?status=active")).json().data.find((x: { title: string }) => x.title === "The Spice Challenge");
    const v = (await req("GET", `/competitions/${spice.id}`, c.tom)).json();
    expect(v.viewer.eligibility.reasons.map((r: { code: string }) => r.code)).toContain("too_young");
  });

  it("cancellation requires a reason shown to entrants", async () => {
    const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "To cancel", format: "video_challenge" })).json().competition.id;
    expect((await req("POST", `/competitions/${id}/cancel`, c.layla, { reason: "no" })).statusCode).toBe(400);
    expect((await req("POST", `/competitions/${id}/cancel`, c.layla, { reason: "Supplier fell through, sorry everyone." })).json().status).toBe("cancelled");
    const [row] = await ctx.handle.db.select().from(competitions).where(and(eq(competitions.id, id)));
    expect(row!.cancelReason).toMatch(/Supplier/);
  });
});
