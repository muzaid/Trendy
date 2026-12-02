/**
 * Expansion X4 — competitions & community: public voting, expert panels, hybrid scoring, objective challenges,
 * disqualification appeals, Prize Vault earnings, Global Champions, achievements, challenge chains and communities.
 */
import {
  achievementAwards, businesses, competitionEntries, competitionVotes, fulfillmentCases, ledgerEntries, supportCases, users,
} from "@vybe/db";
import { and, eq, inArray } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

const MP4 = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/maya-diy-shelf.mp4"));
let ctx: TestCtx;
const EMAIL = {
  layla: "layla@saffronandsalt.example", noor: "noor@example.com", ayesha: "ayesha@example.com", hamza: "hamza@karachithreads.example", ben: "ben@example.com",
  sofia: "sofia@example.com", chloe: "chloe@example.com", felix: "felix@example.com", maya: "maya@example.com", mod: "trust@vybe.example", arjun: "arjun@example.com",
  tom: "tom@example.com", priya: "priya@lumenskin.example", jake: "jake@northwindoutdoor.example", omar: "omar@saffronandsalt.example",
} as const;
type Who = keyof typeof EMAIL;
const c = {} as Record<Who, string>;
let saffronId: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const db = () => ctx.handle.db;
const uid = async (who: Who) => (await db().select().from(users).where(eq(users.email, EMAIL[who])))[0]!.id;
const DAY = 86_400_000;

async function postVideo(cookie: string, caption: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "video", mimeType: "video/mp4", byteSize: MP4.length });
  const id = s.json().asset.id;
  await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": "video/mp4" }, payload: MP4 });
  return (await req("POST", "/videos", cookie, { mediaAssetId: id, caption })).json().video.id as string;
}
async function setTimes(id: string, startH: number, endH: number) {
  const { competitions } = await import("@vybe/db");
  await db().update(competitions).set({ startAt: new Date(Date.now() + startH * 3_600_000), endAt: new Date(Date.now() + endH * 3_600_000) }).where(eq(competitions.id, id));
  await req("GET", `/competitions/${id}`, c.layla); // clock sync
}

const base = (over: Record<string, unknown>) => ({
  tagline: "Cook, film, win", description: "Cook something with our spice blend and film the key moment so the judges and the public can see it.",
  format: "video_challenge", currency: "AED", startAt: hours(0.05), endAt: hours(72), resultsBy: hours(120),
  eligibility: { minAge: 18, maxAge: null, countries: ["AE", "PK"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
  entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "x4kitchen", requireProductTag: false, newVideosOnly: true, minDurationSec: 1, maxDurationSec: 180, instructions: "Post your dish and enter it here.", autoAccept: true },
  prizes: [
    { kind: "rank", rank: 1, title: "AED 20 cash", description: "Paid by Saffron & Salt.", prizeType: "cash", value: "20.00", quantity: 1, fulfillmentMethod: "payout", deliveryDays: 14, claimWindowDays: 14, shipsTo: null, taxResponsibility: "winner", restrictions: "" },
    { kind: "rank", rank: 2, title: "Dinner voucher", description: "Tasting menu for two.", prizeType: "voucher", value: "50.00", quantity: 1, fulfillmentMethod: "email_voucher", deliveryDays: 7, claimWindowDays: 14, shipsTo: null, taxResponsibility: "business", restrictions: "" },
  ],
  participantReward: null, linkedProductIds: [],
  ...over,
});
async function launch(title: string, draft: object) {
  const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title, format: "video_challenge" })).json().competition.id as string;
  const p = await req("PATCH", `/competitions/${id}`, c.layla, { title, ...draft });
  expect(p.statusCode, p.body).toBe(200);
  // Cash prizes need funding proof reviewed by VYBE (covered in competitions.test.ts); here we record that review directly.
  const { competitionPrizes } = await import("@vybe/db");
  await db().update(competitionPrizes).set({ assuranceStatus: "verified" }).where(eq(competitionPrizes.competitionId, id));
  const s = await req("POST", `/competitions/${id}/submit`, c.layla, { confirmations: { holdsPrizes: true, legalAuthority: true, rulesAccurate: true } });
  expect(s.statusCode, s.body).toBe(200);
  if (s.json().status === "review_pending") expect((await req("POST", `/admin/competitions/${id}/review`, c.mod, { decision: "approve", note: "Funding confirmed" })).statusCode).toBe(200);
  await setTimes(id, -0.01, 48);
  return id;
}
async function enter(compId: string, who: Who, extra: object = {}) {
  const r = await req("POST", `/competitions/${compId}/entries`, c[who], { videoId: await postVideo(c[who], `Entry by ${who} #x4kitchen`), acceptRules: true, publicConsent: true, ...extra });
  return r;
}

beforeAll(async () => {
  ctx = await setup();
  for (const k of Object.keys(EMAIL) as Who[]) c[k] = (await login(ctx.app, EMAIL[k])).cookie;
  saffronId = (await db().select().from(businesses).where(eq(businesses.slug, "saffron-and-salt")))[0]!.id;
  // Hamza owns Karachi Threads but competes here, so he uses a personal account (only personal accounts can enter).
  await db().update(users).set({ accountType: "personal" }).where(eq(users.email, EMAIL.hamza));
  // Voters need accounts at least a week old; the test database was just seeded.
  await db().update(users).set({ createdAt: new Date(Date.now() - 60 * DAY) }).where(inArray(users.email, [EMAIL.ben, EMAIL.sofia, EMAIL.chloe, EMAIL.felix]));
}, 60_000);
afterAll(async () => { await ctx.close(); });

describe("hybrid judging: public voting + expert panel", () => {
  let compId: string;
  const entry = {} as Record<"noor" | "ayesha" | "hamza", string>;

  beforeAll(async () => {
    compId = await launch("Hybrid Kitchen", base({
      judgingMethod: "hybrid", rubric: [{ key: "taste", label: "Taste story", weight: 100 }],
      judgingConfig: { weights: { jury: 70, votes: 30 }, voting: { dailyCap: 2, minAccountAgeDays: 7 } },
    }));
    for (const w of ["noor", "ayesha", "hamza"] as const) {
      const r = await enter(compId, w, { publicConsent: w !== "noor" });
      expect(r.statusCode, r.body).toBe(201);
      entry[w] = r.json().entry.id;
    }
  }, 60_000);

  it("the launch check keeps the jury at 50% or more and weights at 100%", async () => {
    const id = (await req("POST", `/businesses/${saffronId}/competitions`, c.layla, { title: "Vote heavy", format: "video_challenge" })).json().competition.id;
    await req("PATCH", `/competitions/${id}`, c.layla, base({ judgingMethod: "hybrid", rubric: [{ key: "taste", label: "Taste", weight: 100 }], judgingConfig: { weights: { jury: 40, votes: 60 } } }));
    expect((await req("GET", `/competitions/${id}/launch-check`, c.layla)).json().issues.map((i: { code: string }) => i.code)).toContain("judging.weights_jury");
    await req("PATCH", `/competitions/${id}`, c.layla, { judgingConfig: { weights: { jury: 70, votes: 20 } } });
    expect((await req("GET", `/competitions/${id}/launch-check`, c.layla)).json().issues.map((i: { code: string }) => i.code)).toContain("judging.weights_total");
  });

  it("publishes the voting rules and tie rule in the official rules", async () => {
    const d = (await req("GET", `/competitions/${compId}`, c.ben)).json().competition;
    expect(d.tieRule).toMatch(/higher jury score/);
    expect(d.officialRules.join(" ")).toMatch(/70% jury score.*30% public vote/);
    expect(d.officialRules.join(" ")).toMatch(/up to 2 a day/);
  });

  it("verified, established accounts can vote once per entry within the daily cap", async () => {
    expect((await req("POST", `/competitions/${compId}/votes`, c.ben, { entryId: entry.noor })).statusCode).toBe(201);
    const dup = await req("POST", `/competitions/${compId}/votes`, c.ben, { entryId: entry.noor });
    expect(dup.statusCode).toBe(409);
    expect((await req("POST", `/competitions/${compId}/votes`, c.ben, { entryId: entry.ayesha })).json().votesLeftToday).toBe(0);
    const cap = await req("POST", `/competitions/${compId}/votes`, c.ben, { entryId: entry.hamza });
    expect(cap.statusCode).toBe(409);
    expect(cap.json().error.message).toMatch(/today's 2 votes/);
    const state = (await req("GET", `/competitions/${compId}/vote-state`, c.ben)).json();
    expect(state).toMatchObject({ voting: true, open: true, votesLeftToday: 0, countsHidden: true });
    expect(state.votedEntryIds).toHaveLength(2);
  });

  it("refuses own-entry, sponsor-team, new-account and unverified voters", async () => {
    expect((await req("POST", `/competitions/${compId}/votes`, c.noor, { entryId: entry.noor })).statusCode).toBe(403);
    const team = await req("POST", `/competitions/${compId}/votes`, c.omar, { entryId: entry.noor });
    expect(team.statusCode).toBe(403);
    expect(team.json().error.message).toMatch(/sponsor's team/);
    // Business accounts are refused before any other rule.
    expect((await req("POST", `/competitions/${compId}/votes`, c.layla, { entryId: entry.noor })).json().error.message).toMatch(/Business accounts/);
    expect((await req("POST", `/competitions/${compId}/votes`, c.arjun, { entryId: entry.noor })).json().error.message).toMatch(/at least 7 days old/);
    await db().update(users).set({ emailVerifiedAt: null }).where(eq(users.email, EMAIL.felix));
    expect((await req("POST", `/competitions/${compId}/votes`, c.felix, { entryId: entry.hamza })).json().error.message).toMatch(/Verify your email/);
    await db().update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.email, EMAIL.felix));
    for (const w of ["sofia", "chloe", "felix"] as const) expect((await req("POST", `/competitions/${compId}/votes`, c[w], { entryId: entry.hamza })).statusCode).toBe(201);
  });

  it("invited expert judges can't be entrants, and must declare conflicts before scoring", async () => {
    expect((await req("POST", `/competitions/${compId}/judges`, c.layla, { handle: "@noor.cooks" })).statusCode).toBe(409);
    expect((await req("POST", `/competitions/${compId}/judges`, c.layla, { handle: "@maya.makes" })).statusCode).toBe(201);
    expect((await req("GET", "/me/judging", c.maya)).json().data[0]).toMatchObject({ status: "invited", conflictsDeclared: false });
    await req("POST", `/competitions/${compId}/judging/accept`, c.maya);
    await setTimes(compId, -2, -0.01);
    expect((await req("POST", `/competitions/${compId}/votes`, c.sofia, { entryId: entry.noor })).json().error.message).toMatch(/Voting is closed/);
    expect((await req("POST", `/competitions/${compId}/start-judging`, c.layla)).statusCode).toBe(200);
    const early = await req("PUT", `/entries/${entry.ayesha}/score`, c.maya, { scores: { taste: 9 } });
    expect(early.statusCode).toBe(409);
    expect(early.json().error.message).toMatch(/Declare any conflicts/);
    expect((await req("PUT", `/competitions/${compId}/judging/conflicts`, c.maya, { hasConflict: true, entryIds: [entry.noor], note: "Noor is my cousin." })).statusCode).toBe(200);
    expect((await req("PUT", `/entries/${entry.noor}/score`, c.maya, { scores: { taste: 10 } })).statusCode).toBe(403);
    expect((await req("PUT", `/entries/${entry.ayesha}/score`, c.maya, { scores: { taste: 9 } })).statusCode).toBe(200);
    expect((await req("PUT", `/entries/${entry.hamza}/score`, c.maya, { scores: { taste: 6 } })).statusCode).toBe(200);
    const list = (await req("GET", `/competitions/${compId}/review-entries`, c.maya)).json();
    expect(list.viewerRole).toBe("panel_judge");
    expect(list.data.find((e: { id: string }) => e.id === entry.noor)).toMatchObject({ conflicted: true, eligibility: null, votes: null });
    for (const [w, s] of [["noor", 9], ["ayesha", 7], ["hamza", 8]] as const) await req("PUT", `/entries/${entry[w]}/score`, c.layla, { scores: { taste: s } });
  });

  it("flagged voting blocks results until VYBE staff review it", async () => {
    // Ten votes from brand-new accounts within minutes: the integrity check flags the entry.
    const voters = await db().select().from(users).where(inArray(users.email, ["omar@saffronandsalt.example", EMAIL.jake, EMAIL.priya, "lena@pixelforge.example", EMAIL.arjun, EMAIL.tom, "ops@vybe.example", EMAIL.maya]));
    for (const v of voters) await db().insert(competitionVotes).values({ competitionId: compId, entryId: entry.hamza, voterUserId: v.id });
    const blocked = await req("POST", `/competitions/${compId}/finalize`, c.layla, {});
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.message).toMatch(/flagged for review/);
    const summary = (await req("GET", `/competitions/${compId}/votes/summary`, c.mod)).json();
    expect(summary.flagged).toBe(1);
    expect((await req("GET", "/admin/vote-reviews", c.mod)).json().data.map((x: { id: string }) => x.id)).toContain(compId);
    expect((await req("POST", `/competitions/${compId}/votes/void`, c.layla, { entryId: entry.hamza, scope: "new_accounts", reason: "Coordinated new accounts" })).statusCode).toBe(404);
    expect((await req("POST", `/competitions/${compId}/votes/void`, c.mod, { entryId: entry.hamza, scope: "new_accounts", reason: "Coordinated votes from new accounts" })).json().voided).toBe(8);
    expect((await req("POST", `/competitions/${compId}/votes/review`, c.mod, { note: "Voided 8 coordinated votes; the rest look organic." })).statusCode).toBe(200);
  });

  it("combines jury and votes with the published weights; votes can change the winner", async () => {
    const fin = await req("POST", `/competitions/${compId}/finalize`, c.layla, {});
    expect(fin.statusCode, fin.body).toBe(200);
    // Jury (0–100): noor 90 (Maya conflicted), ayesha 80, hamza 70. Valid votes: noor 1, ayesha 1, hamza 3.
    // Hybrid = 0.7 × jury + 0.3 × (votes / 3 × 100): hamza 79, noor 73, ayesha 66.
    const res = (await req("GET", `/competitions/${compId}/results`, c.ben)).json();
    expect(res.method).toBe("hybrid");
    expect(res.winners.map((w: { rank: number; score: string }) => [w.rank, Number(w.score)])).toEqual([[1, 79], [2, 73]]);
  });

  it("Prize Vault: a cash prize is recorded in Earnings, then confirmed when the winner receives it", async () => {
    const earnings = (await req("GET", "/me/earnings", c.hamza)).json();
    const prize = earnings.categories.find((x: { key: string }) => x.key === "competition_prize");
    expect(prize.totals).toEqual([{ currency: "AED", available: 0, pending: 2000, held: 0 }]);
    const vault = (await req("GET", "/me/rewards", c.hamza)).json().data.find((r: { method: string }) => r.method === "payout");
    expect(vault.business).toMatchObject({ name: "Saffron & Salt Kitchen", verified: true });
    expect(vault.competition.rulesUrl).toBe(`/c/${compId}#rules`);
    expect(vault.prize.prizeType).toBe("cash");
    expect((await req("POST", `/fulfillment/${vault.id}/claim`, c.hamza, { note: "Bank details sent to the sponsor", confirmEligible: true })).statusCode).toBe(200);
    expect((await req("POST", `/fulfillment/${vault.id}/confirm-receipt`, c.hamza)).statusCode).toBe(200);
    const after = (await req("GET", "/me/earnings", c.hamza)).json().categories.find((x: { key: string }) => x.key === "competition_prize");
    expect(after.totals).toEqual([{ currency: "AED", available: 2000, pending: 0, held: 0 }]);
    // Idempotent: replaying the step doesn't double-count.
    const { syncPrizeEarnings } = await import("../src/modules/fulfillment/service");
    const [cs] = await db().select().from(fulfillmentCases).where(eq(fulfillmentCases.id, vault.id));
    await syncPrizeEarnings(db(), cs!, "closed");
    const rows = await db().select().from(ledgerEntries).where(and(eq(ledgerEntries.kind, "competition_prize"), eq(ledgerEntries.referenceId, vault.id)));
    expect(rows).toHaveLength(3);
  });

  it("Global Champions lists consented, delivered winners from verified businesses only", async () => {
    const ch = (await req("GET", "/champions")).json();
    const hamza = ch.champions.find((x: { handle: string | null }) => x.handle === "hamza.threads");
    expect(hamza).toMatchObject({ wins: 1, title: "Champion" });
    expect(ch.champions.some((x: { handle: string | null }) => x.handle === "noor.cooks")).toBe(false);
    await db().update(businesses).set({ verificationStatus: "unverified" }).where(eq(businesses.id, saffronId));
    expect((await req("GET", "/champions")).json().champions.some((x: { handle: string | null }) => x.handle === "hamza.threads")).toBe(false);
    await db().update(businesses).set({ verificationStatus: "verified" }).where(eq(businesses.id, saffronId));
  });
});

describe("objective challenge with a disqualification appeal", () => {
  let compId: string;
  const entry = {} as Record<"noor" | "ayesha" | "hamza", string>;

  beforeAll(async () => {
    compId = await launch("Fastest plate", base({
      judgingMethod: "objective", rubric: [],
      judgingConfig: { objective: { metricLabel: "Fastest plate-up", unit: "seconds", direction: "lower", evidenceHelp: "Show a visible timer in one continuous take." } },
    }));
  }, 30_000);

  it("requires a claimed result and evidence on entry", async () => {
    const missing = await enter(compId, "noor");
    expect(missing.statusCode).toBe(400);
    for (const [w, v] of [["noor", 30], ["ayesha", 25], ["hamza", 20]] as const) {
      const r = await enter(compId, w, { objective: { claimedValue: v, evidenceNote: "Timer visible in the top corner throughout." } });
      expect(r.statusCode, r.body).toBe(201);
      entry[w] = r.json().entry.id;
    }
    const [e] = await db().select().from(competitionEntries).where(eq(competitionEntries.id, entry.noor));
    expect(e).toMatchObject({ claimedValue: "30", objectiveStatus: "pending" });
  });

  it("disqualifies with the rule and reason; the entrant appeals to VYBE; results wait for the decision", async () => {
    expect((await req("POST", `/entries/${entry.hamza}/disqualify`, c.layla, { rule: "Timer", reason: "Too short" })).statusCode).toBe(400);
    expect((await req("POST", `/entries/${entry.hamza}/disqualify`, c.layla, { rule: "Continuous take", reason: "The video cuts away from the timer at 0:12, so the time can't be checked." })).statusCode).toBe(201);
    const mine = (await req("GET", "/me/entries", c.hamza)).json().data.find((e: { id: string }) => e.id === entry.hamza);
    expect(mine.status).toBe("rejected");
    expect(mine.disqualification).toMatchObject({ rule: "Continuous take", appealedAt: null });
    const ap = await req("POST", `/disqualifications/${mine.disqualification.id}/appeal`, c.hamza, { statement: "The cut is a phone notification overlay; the raw file shows the timer running throughout." });
    expect(ap.statusCode, ap.body).toBe(201);
    const [sc] = await db().select().from(supportCases).where(eq(supportCases.id, ap.json().caseId));
    expect(sc).toMatchObject({ responsibility: "platform", category: "competition", status: "open" });
    expect((await req("POST", `/disqualifications/${mine.disqualification.id}/appeal`, c.hamza, { statement: "Appealing a second time to be sure it's seen." })).statusCode).toBe(409);

    await setTimes(compId, -2, -0.01);
    await req("POST", `/competitions/${compId}/start-judging`, c.layla);
    const wait = await req("POST", `/competitions/${compId}/finalize`, c.layla, {});
    expect(wait.statusCode).toBe(409);
    expect(wait.json().error.message).toMatch(/disqualification appeal/);
    expect((await req("POST", `/disqualifications/${mine.disqualification.id}/decide`, c.layla, { decision: "reinstated", note: "Checked the raw file." })).statusCode).toBe(404);
    expect((await req("POST", `/disqualifications/${mine.disqualification.id}/decide`, c.mod, { decision: "reinstated", note: "The raw file shows the timer throughout." })).statusCode).toBe(200);
    const [back] = await db().select().from(competitionEntries).where(eq(competitionEntries.id, entry.hamza));
    expect(back!.status).toBe("accepted");
    const [resolved] = await db().select().from(supportCases).where(eq(supportCases.id, ap.json().caseId));
    expect(resolved!.status).toBe("resolved");
  });

  it("results need every result verified or rejected; lowest verified time wins and rejected evidence can't win", async () => {
    expect((await req("POST", `/competitions/${compId}/finalize`, c.layla, {})).json().error.message).toMatch(/Verify or reject/);
    expect((await req("PUT", `/entries/${entry.ayesha}/objective`, c.layla, { decision: "reject", note: "short" })).statusCode).toBe(400);
    await req("PUT", `/entries/${entry.ayesha}/objective`, c.layla, { decision: "reject", note: "The timer starts after the plating begins." });
    await req("PUT", `/entries/${entry.noor}/objective`, c.layla, { decision: "verify", value: 31 });
    await req("PUT", `/entries/${entry.hamza}/objective`, c.layla, { decision: "verify", value: 20 });
    const fin = await req("POST", `/competitions/${compId}/finalize`, c.layla, {});
    expect(fin.statusCode, fin.body).toBe(200);
    expect(fin.json().ranked).toBe(2);
    const res = (await req("GET", `/competitions/${compId}/results`, c.noor)).json();
    expect(res.winners.map((w: { rank: number; score: string }) => [w.rank, Number(w.score)])).toEqual([[1, -20], [2, -31]]);
  });
});

describe("achievements & reputation", () => {
  it("are earned from activity, carry evidence, and can't be re-earned after revocation", async () => {
    const mine = (await req("GET", "/me/achievements", c.noor)).json();
    const first = mine.achievements.find((a: { code: string }) => a.code === "first_entry");
    expect(first).toMatchObject({ state: "active", points: 10 });
    expect(first.evidence.acceptedEntries).toBeGreaterThanOrEqual(1);
    expect(mine.reputation.points).toBeGreaterThanOrEqual(10);
    expect(mine.note).toMatch(/can't be bought/);
    expect((await req("GET", "/me/achievements", c.hamza)).json().achievements.map((a: { code: string }) => a.code)).toContain("prize_winner");

    expect((await req("POST", `/admin/achievements/${first.id}/revoke`, c.layla, { reason: "Entries were bought." })).statusCode).toBe(404);
    expect((await req("POST", `/admin/achievements/${first.id}/revoke`, c.mod, { reason: "Entry used a purchased video." })).statusCode).toBe(200);
    const again = (await req("GET", "/me/achievements", c.noor)).json();
    expect(again.achievements.find((a: { code: string }) => a.code === "first_entry")).toMatchObject({ state: "revoked", revokeReason: "Entry used a purchased video." });
    expect((await db().select().from(achievementAwards).where(eq(achievementAwards.subjectId, await uid("noor")))).filter((a) => a.code === "first_entry")).toHaveLength(1);
    expect((await req("GET", "/users/noor.cooks/achievements")).json().achievements.some((a: { code: string }) => a.code === "first_entry")).toBe(false);

    // The holder can appeal through the Support Center; VYBE handles it.
    const sc = await req("POST", "/support/cases", c.noor, { category: "account", subject: "Achievement removed", description: "The video was my own; I can share the original file.", link: { type: "achievement", id: first.id } });
    expect(sc.statusCode, sc.body).toBe(201);
    expect(sc.json().case.responsibility ?? "platform").toBe("platform");
    expect((await req("POST", "/support/cases", c.ben, { category: "account", subject: "Not mine", description: "Trying to appeal someone else's achievement.", link: { type: "achievement", id: first.id } })).statusCode).toBe(404);
  });
});

describe("challenge chains", () => {
  let chainId: string, v1: string, v2: string, v3: string;

  it("starts from your own public video and links responses into a lineage", async () => {
    v1 = await postVideo(c.noor, "Plate-up challenge #chain");
    expect((await req("POST", "/chains", c.ben, { videoId: v1, title: "Not mine" })).statusCode).toBe(404);
    const created = await req("POST", "/chains", c.noor, { videoId: v1, title: "One-minute plate-up" });
    expect(created.statusCode, created.body).toBe(201);
    chainId = created.json().id;
    v2 = await postVideo(c.ayesha, "My plate-up");
    v3 = await postVideo(c.ben, "Answering Ayesha");
    expect((await req("POST", `/chains/${chainId}/respond`, c.ayesha, { videoId: v2 })).json().depth).toBe(1);
    expect((await req("POST", `/chains/${chainId}/respond`, c.ben, { videoId: v3, parentVideoId: v2 })).json().depth).toBe(2);
    expect((await req("POST", `/chains/${chainId}/respond`, c.ben, { videoId: v3 })).statusCode).toBe(409);
    const chain = (await req("GET", `/chains/${chainId}`, c.sofia)).json();
    expect(chain.chain).toMatchObject({ responses: 2, participants: 2, competition: null });
    expect(chain.chain.prizeNote).toMatch(/don't count toward any prize/);
    expect(chain.responses.map((r: { parentVideoId: string }) => r.parentVideoId)).toEqual([v1, v2]);
    expect((await req("GET", `/videos/${v3}/chain`)).json().chain).toMatchObject({ id: chainId, role: "response", depth: 2 });
  });

  it("only links competitions that are open", async () => {
    const vx = await postVideo(c.noor, "Another start");
    const { competitions } = await import("@vybe/db");
    const [closed] = await db().select().from(competitions).where(eq(competitions.status, "finalized")).limit(1);
    expect((await req("POST", "/chains", c.noor, { videoId: vx, title: "Linked chain", competitionId: closed!.id })).statusCode).toBe(400);
  });

  it("invitations respect each person's setting, once per chain, and a daily limit", async () => {
    await req("PUT", "/me/chain-settings", c.chloe, { invites: "nobody" });
    expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "chloe.skin" })).json().error.message).toMatch(/doesn't accept/);
    await req("PUT", "/me/chain-settings", c.felix, { invites: "businesses_i_follow" });
    expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "felix.plays" })).json().error.message).toMatch(/businesses they follow/);
    expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "ayesha.styles" })).statusCode).toBe(409); // already joined
    expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "sofia.eats" })).statusCode).toBe(201);
    expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "sofia.eats" })).statusCode).toBe(409);
    for (const h of ["maya.makes", "arjun.moves", "tom.teen", "hamza.threads"]) expect((await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: h })).statusCode).toBe(201);
    const over = await req("POST", `/chains/${chainId}/invite`, c.noor, { handle: "priya.lumen" });
    expect(over.statusCode).toBe(409);
    expect(over.json().error.message).toMatch(/5 chain invitations a day/);
    const inv = (await req("GET", "/me/chain-invitations", c.sofia)).json();
    expect(inv.data).toHaveLength(1);
    expect((await req("POST", `/chain-invitations/${inv.data[0].id}/decline`, c.sofia)).statusCode).toBe(200);
    expect((await req("GET", "/me/chain-invitations", c.sofia)).json().data).toHaveLength(0);
  });
});

describe("business communities", () => {
  let id: string, slug: string;
  const posts: string[] = [];

  it("the business creates a community with rules; people join by accepting them", async () => {
    expect((await req("POST", `/businesses/${saffronId}/communities`, c.layla, { name: "Saffron Home Cooks", description: "Share what you cook from our recipes.", rules: "short" })).statusCode).toBe(400);
    expect((await req("POST", `/businesses/${saffronId}/communities`, c.ben, { name: "Fake", description: "Not my business at all, really.", rules: "Be kind and stay on topic, please." })).statusCode).toBe(404);
    const r = await req("POST", `/businesses/${saffronId}/communities`, c.layla, { name: "Saffron Home Cooks", description: "Share what you cook from our recipes and swap tips.", rules: "Be kind. Stay on topic. No selling or spam links." });
    expect(r.statusCode, r.body).toBe(201);
    ({ id, slug } = r.json());
    expect((await req("POST", `/communities/${id}/posts`, c.ben, { body: "Hello!" })).statusCode).toBe(403);
    expect((await req("POST", `/communities/${id}/join`, c.ben, {})).statusCode).toBe(400);
    expect((await req("POST", `/communities/${id}/join`, c.ben, { acceptRules: true })).statusCode).toBe(200);
    expect((await req("GET", `/communities/${slug}`, c.ben)).json().viewer).toMatchObject({ joined: true, role: "member", canModerate: false });
  });

  it("anti-spam: new members can't post links, and top-level posts are rate limited", async () => {
    const link = await req("POST", `/communities/${id}/posts`, c.ben, { body: "Great deals at https://spam.example" });
    expect(link.statusCode).toBe(400);
    expect(JSON.stringify(link.json().error)).toMatch(/after 24 hours/);
    for (let i = 0; i < 3; i++) {
      const p = await req("POST", `/communities/${id}/posts`, c.ben, { body: `Tried the lentil soup, attempt ${i + 1}` });
      expect(p.statusCode).toBe(201);
      posts.push(p.json().id);
    }
    expect((await req("POST", `/communities/${id}/posts`, c.ben, { body: "One more post" })).statusCode).toBe(409);
    await req("POST", `/communities/${id}/join`, c.noor, { acceptRules: true });
    expect((await req("POST", `/communities/${id}/posts`, c.noor, { body: "Add more lemon!", parentId: posts[0] })).statusCode).toBe(201);
    expect((await req("POST", `/communities/${id}/posts`, c.noor, { body: "Official news", asBusiness: true })).statusCode).toBe(403);
    expect((await req("POST", `/communities/${id}/posts`, c.layla, { body: "New recipe drops Friday!", asBusiness: true })).statusCode).toBe(201);
  });

  it("moderators hide posts with a reason; others stop seeing them; reports go to VYBE", async () => {
    expect((await req("POST", `/community-posts/${posts[1]}/moderate`, c.noor, { action: "hide", reason: "Off topic" })).statusCode).toBe(403);
    expect((await req("POST", `/community-posts/${posts[1]}/moderate`, c.layla, { action: "hide", reason: "Duplicate post" })).statusCode).toBe(200);
    const asNoor = (await req("GET", `/communities/${id}/posts`, c.noor)).json().data.map((p: { id: string }) => p.id);
    expect(asNoor).not.toContain(posts[1]);
    const asBen = (await req("GET", `/communities/${id}/posts`, c.ben)).json().data.find((p: { id: string }) => p.id === posts[1]);
    expect(asBen).toMatchObject({ status: "hidden", moderationReason: "Duplicate post" });
    const asLayla = (await req("GET", `/communities/${id}/posts`, c.layla)).json().data.find((p: { id: string }) => p.id === posts[1]);
    expect(asLayla.body).toMatch(/attempt 2/);
    const thread = (await req("GET", `/communities/${id}/posts`, c.noor)).json().data.find((p: { id: string }) => p.id === posts[0]);
    expect(thread.replies).toHaveLength(1);
    expect((await req("POST", "/reports", c.noor, { targetType: "community_post", targetId: posts[2], reason: "spam" })).statusCode).toBe(201);
  });

  it("roles: the team appoints moderators; moderators can mute but not ban; muted members can't post", async () => {
    const benId = await uid("ben"), noorId = await uid("noor");
    expect((await req("GET", `/communities/${id}/members`, c.ben)).statusCode).toBe(403);
    expect((await req("POST", `/communities/${id}/members/${noorId}`, c.layla, { action: "make_moderator" })).statusCode).toBe(200);
    expect((await req("POST", `/communities/${id}/members/${benId}`, c.noor, { action: "ban" })).statusCode).toBe(403);
    expect((await req("POST", `/communities/${id}/members/${benId}`, c.noor, { action: "mute", hours: 1 })).statusCode).toBe(200);
    const muted = await req("POST", `/communities/${id}/posts`, c.ben, { body: "Still here?", parentId: posts[0] });
    expect(muted.statusCode).toBe(400);
    expect(JSON.stringify(muted.json().error)).toMatch(/muted/);
    expect((await req("GET", "/communities?q=saffron")).json().data.find((x: { slug: string }) => x.slug === slug)).toMatchObject({ members: 2 });
  });
});
