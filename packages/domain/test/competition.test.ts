import { describe, expect, it } from "vitest";
import {
  allocateParticipantRewards, canTransition, canTransitionEntry, checkEntryVideo, clockStatus, competitionDraftSchema, evaluateEligibility,
  launchCheck, liability, officialRules, participantPlaces, prizeRiskTier, rankEntries, rubricScore, seededOrder, type CompetitionDraftInput, type CountryPolicy,
} from "../src";

const NOW = new Date("2026-12-01T12:00:00Z");
const inHours = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

const policy = (country: string, over: Partial<CountryPolicy> = {}): CountryPolicy => ({
  country, competitionsEnabled: true, minAge: 18, randomDrawAllowed: false, purchaseRequiredAllowed: false, ...over,
});

const base: CompetitionDraftInput = {
  title: "Spice Challenge", description: "Cook something with za'atar and film it in under a minute for the judges.",
  format: "video_challenge", currency: "USD", startAt: inHours(1), endAt: inHours(24 * 7), resultsBy: inHours(24 * 10),
  judgingMethod: "jury_rubric", rubric: [{ key: "creativity", label: "Creativity", weight: 60 }, { key: "technique", label: "Technique", weight: 40 }],
  eligibility: { minAge: 18, countries: ["US"] },
  entryRules: { instructions: "Post a video using za'atar." },
  prizes: [
    { kind: "rank", rank: 1, title: "Dinner for two", description: "Tasting menu", prizeType: "voucher", value: "80.00", fulfillmentMethod: "email_voucher", deliveryDays: 7, taxResponsibility: "business" },
  ],
  participantReward: { title: "Dessert voucher", rewardType: "voucher", completionCriteria: "Your entry is accepted by the judges.", unitValue: "0.10", cap: 100, inventoryCommitted: 100, fulfillmentMethod: "email_voucher", deliveryDays: 7 },
};

function check(over: Partial<CompetitionDraftInput> = {}, extra: { policies?: CountryPolicy[]; prizes?: ("none" | "evidence_submitted" | "verified" | "rejected")[]; reward?: "none" | "evidence_submitted" | "verified" | "rejected" } = {}) {
  const draft = competitionDraftSchema.parse({ ...base, ...over });
  return launchCheck({
    draft, now: NOW, policies: extra.policies ?? draft.eligibility.countries.map((c) => policy(c)),
    assurance: { prizes: extra.prizes ?? draft.prizes.map(() => "none"), reward: extra.reward ?? "none" }, validProductIds: [],
  });
}
const codes = (r: ReturnType<typeof check>) => r.issues.map((i) => i.code);

describe("lifecycle", () => {
  it("allows only defined transitions", () => {
    expect(canTransition("draft", "review_pending")).toBe(true);
    expect(canTransition("active", "submission_closed")).toBe(true);
    expect(canTransition("active", "draft")).toBe(false);
    expect(canTransition("finalized", "active")).toBe(false);
    expect(canTransition("cancelled", "active")).toBe(false);
    expect(canTransitionEntry("withdrawn", "accepted")).toBe(false);
    expect(canTransitionEntry("submitted", "accepted")).toBe(true);
  });
  it("advances with the clock", () => {
    const s = new Date(NOW.getTime() - 1000), e = new Date(NOW.getTime() + 1000);
    expect(clockStatus("scheduled", s, e, NOW)).toBe("active");
    expect(clockStatus("scheduled", new Date(NOW.getTime() - 5000), new Date(NOW.getTime() - 1000), NOW)).toBe("submission_closed");
    expect(clockStatus("active", s, new Date(NOW.getTime() - 1), NOW)).toBe("submission_closed");
    expect(clockStatus("judging", s, e, NOW)).toBe("judging");
  });
});

describe("launch gate", () => {
  it("passes a complete low-risk competition without review", () => {
    const r = check();
    expect(r.issues).toEqual([]);
    expect(r.ready).toBe(true);
    expect(r.requiresReview).toBe(false);
  });

  it("blocks when there is no 1st-place prize or places have gaps", () => {
    expect(codes(check({ prizes: [] }))).toContain("prizes.none");
    const gap = check({ prizes: [{ ...base.prizes![0]!, rank: 2 }] });
    expect(codes(gap)).toContain("prizes.rank_gap");
  });

  it("blocks incomplete prize terms", () => {
    const r = check({ prizes: [{ ...base.prizes![0]!, description: "", restrictions: "" }] });
    expect(codes(r)).toContain("prizes.terms");
  });

  it("requires the guaranteed reward's inventory to cover its cap", () => {
    const r = check({ participantReward: { ...base.participantReward!, cap: 500, inventoryCommitted: 200 } });
    expect(codes(r)).toContain("reward.inventory_short");
  });

  it("requires evidence and platform review for medium/high-value prizes", () => {
    const hi = { ...base.prizes![0]!, value: "2500.00", prizeType: "physical" as const, fulfillmentMethod: "shipping" as const };
    expect(codes(check({ prizes: [hi] }))).toContain("assurance.evidence_missing");
    const submitted = check({ prizes: [hi] }, { prizes: ["evidence_submitted"] });
    expect(submitted.ready).toBe(true);
    expect(submitted.requiresReview).toBe(true);
    const verified = check({ prizes: [hi] }, { prizes: ["verified"] });
    expect(verified.requiresReview).toBe(false);
    expect(codes(check({ prizes: [hi] }, { prizes: ["rejected"] }))).toContain("assurance.rejected");
  });

  it("treats a large reward pool as high-risk even with tiny unit values", () => {
    const r = check({ participantReward: { ...base.participantReward!, unitValue: "5.00", cap: 1000, inventoryCommitted: 1000 } });
    expect(codes(r)).toContain("assurance.reward_evidence_missing");
  });

  it("enforces country policy: availability, minimum age, random draws, purchase requirement", () => {
    expect(codes(check({}, { policies: [policy("US", { competitionsEnabled: false })] }))).toContain("policy.country_disabled");
    expect(codes(check({ eligibility: { minAge: 16, countries: ["US"] } }))).toContain("policy.min_age");
    expect(codes(check({ judgingMethod: "random_draw" }))).toContain("policy.random_draw");
    expect(check({ judgingMethod: "random_draw" }, { policies: [policy("US", { randomDrawAllowed: true })] }).issues.some((i) => i.code === "policy.random_draw")).toBe(false);
    expect(codes(check({ eligibility: { minAge: 18, countries: ["US"], requiresPurchase: true } }))).toContain("policy.purchase_required");
  });

  it("validates schedule and judging configuration", () => {
    expect(codes(check({ endAt: inHours(0.5) }))).toContain("schedule.too_short");
    expect(codes(check({ startAt: inHours(-48) }))).toContain("schedule.start_past");
    expect(codes(check({ resultsBy: inHours(1) }))).toContain("schedule.results_before_end");
    expect(codes(check({ rubric: [] }))).toContain("judging.rubric_missing");
    expect(codes(check({ judgingMethod: "engagement", engagementMetric: null }))).toContain("judging.metric_missing");
  });

  it("requires cash prizes to use payouts and physical prizes to ship everywhere eligible", () => {
    const cash = { ...base.prizes![0]!, prizeType: "cash" as const, fulfillmentMethod: "email_voucher" as const };
    expect(codes(check({ prizes: [cash] }))).toContain("prizes.cash_payout");
    const phys = { ...base.prizes![0]!, prizeType: "physical" as const, fulfillmentMethod: "shipping" as const, shipsTo: ["GB" as const] };
    expect(codes(check({ prizes: [phys], eligibility: { minAge: 18, countries: ["US", "GB"] } }))).toContain("prizes.shipping_gap");
  });

  it("computes total liability across prizes and capped rewards", () => {
    const l = liability([{ title: "A", rank: 1, awardName: null, prizeType: "voucher", valueMinor: 8000, quantity: 2 }], { title: "R", unitValueMinor: 10, cap: 100, rewardType: "voucher" }, "USD");
    expect(l.totalMinor).toBe(16000 + 1000);
  });

  it("classifies risk tiers (cash never low)", () => {
    expect(prizeRiskTier("voucher", 5000, "USD")).toBe("low");
    expect(prizeRiskTier("physical", 25000, "USD")).toBe("medium");
    expect(prizeRiskTier("physical", 150000, "USD")).toBe("high");
    expect(prizeRiskTier("cash", 1000, "USD")).toBe("medium");
    expect(prizeRiskTier("cash", 60000, "USD")).toBe("high");
    expect(prizeRiskTier("physical", 15000000, "PKR")).toBe("medium"); // ≈ $540
  });

  it("generates official rules that disclose the reward cap and judging", () => {
    const lines = officialRules(competitionDraftSchema.parse(base), "Saffron & Salt");
    expect(lines.join(" ")).toMatch(/first 100 qualifying entrants/);
    expect(lines.join(" ")).toMatch(/Creativity \(60%\)/);
    expect(lines.join(" ")).toMatch(/No purchase necessary/);
  });
});

describe("eligibility", () => {
  const rules = { eligibility: competitionDraftSchema.parse(base).eligibility, entryRules: { maxEntriesPerPerson: 1 } };
  const ok = { userId: "u", birthDate: new Date("1990-01-01"), country: "US", accountCreatedAt: new Date("2025-01-01"), status: "active", followsBusiness: false, isBusinessMember: false, activeEntries: 0 };

  it("accepts an eligible entrant and snapshots the facts", () => {
    const r = evaluateEligibility(rules, ok, NOW);
    expect(r.eligible).toBe(true);
    expect(r.snapshot).toMatchObject({ age: 36, country: "US" });
  });
  it("explains every failed rule", () => {
    const r = evaluateEligibility({ ...rules, eligibility: { ...rules.eligibility, mustFollowBusiness: true, minAccountAgeDays: 30 } },
      { ...ok, birthDate: new Date("2010-01-01"), country: "BR", accountCreatedAt: new Date("2026-11-30"), isBusinessMember: true, activeEntries: 1 }, NOW);
    expect(r.reasons.map((x) => x.code).sort()).toEqual(["account_too_new", "country", "entry_limit", "must_follow", "team_member", "too_young"]);
  });
});

describe("participant limit", () => {
  const rules = (maxParticipants: number | null) => ({ eligibility: competitionDraftSchema.parse(base).eligibility, entryRules: { maxEntriesPerPerson: 2, maxParticipants } });
  const person = { userId: "u", birthDate: new Date("1990-01-01"), country: "US", accountCreatedAt: new Date("2025-01-01"), status: "active", followsBusiness: false, isBusinessMember: false, activeEntries: 0 };

  it("counts places left", () => {
    expect(participantPlaces(null, 10)).toBeNull();
    expect(participantPlaces(50, 12)).toEqual({ limit: 50, taken: 12, left: 38, full: false });
    expect(participantPlaces(3, 3)).toEqual({ limit: 3, taken: 3, left: 0, full: true });
    expect(participantPlaces(3, 5)).toEqual({ limit: 3, taken: 3, left: 0, full: true });
  });
  it("stops new participants when every place is taken", () => {
    const r = evaluateEligibility(rules(3), { ...person, participants: 3 }, NOW);
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual([{ code: "full", message: "All 3 places have been taken." }]);
    expect(evaluateEligibility(rules(3), { ...person, participants: 2 }, NOW).eligible).toBe(true);
    expect(evaluateEligibility(rules(null), { ...person, participants: 999 }, NOW).eligible).toBe(true);
  });
  it("lets someone who already holds a place add another entry", () => {
    expect(evaluateEligibility(rules(3), { ...person, participants: 3, activeEntries: 1 }, NOW).eligible).toBe(true);
  });
  it("needs room for every prize and is disclosed in the official rules", () => {
    const d = competitionDraftSchema.parse({ ...base, entryRules: { ...base.entryRules, maxParticipants: 40 } });
    expect(officialRules(d, "Saffron & Salt").join(" ")).toMatch(/Limited to 40 participants, first come first served/);
    expect(competitionDraftSchema.parse(base).entryRules.maxParticipants).toBeNull();
  });
});

describe("entry video checks", () => {
  const r = competitionDraftSchema.parse({ ...base, entryRules: { instructions: "Post a video using za'atar.", requiredHashtag: "spicechallenge", minDurationSec: 5, maxDurationSec: 60 } }).entryRules;
  const v = { ownerMatches: true, published: true, public: true, approved: true, createdAt: new Date(NOW.getTime() + 1000), durationMs: 8000, hashtags: ["spicechallenge"] };
  it("accepts a valid video", () => expect(checkEntryVideo(r, v, NOW, false)).toEqual([]));
  it("rejects old, private, unmoderated, wrong-length or untagged videos", () => {
    const problems = checkEntryVideo(r, { ...v, ownerMatches: false, public: false, approved: false, createdAt: new Date(NOW.getTime() - 1000), durationMs: 90_000, hashtags: [] }, NOW, false);
    expect(problems.map((p) => p.code).sort()).toEqual(["duration", "hashtag", "in_review", "not_owner", "not_public", "too_old"]);
  });
});

describe("scoring & awards", () => {
  it("computes a weighted rubric score averaged across judges", () => {
    const rubric = [{ key: "a", weight: 60 }, { key: "b", weight: 40 }];
    expect(rubricScore(rubric, [{ a: 10, b: 5 }])).toBe(80);
    expect(rubricScore(rubric, [{ a: 10, b: 5 }, { a: 5, b: 10 }])).toBe(75); // (80 + 70) / 2
    expect(rubricScore(rubric, [])).toBeNull();
  });
  it("ranks deterministically with the published tie-break and one prize per person", () => {
    const t = (m: number) => new Date(NOW.getTime() + m * 60000);
    const ranked = rankEntries([
      { entryId: "e1", userId: "u1", score: 80, submittedAt: t(10) },
      { entryId: "e2", userId: "u2", score: 80, submittedAt: t(5) }, // tie → earlier wins
      { entryId: "e3", userId: "u1", score: 95, submittedAt: t(1) }, // u1's best counts once
      { entryId: "e4", userId: "u3", score: 50, submittedAt: t(2) },
    ]);
    expect(ranked.map((r) => [r.entryId, r.rank])).toEqual([["e3", 1], ["e2", 2], ["e4", 3]]);
  });
  it("allocates participant rewards one per person, in submission order, up to the cap", () => {
    const t = (m: number) => new Date(NOW.getTime() + m * 60000);
    const { awarded, overCap } = allocateParticipantRewards([
      { entryId: "a", userId: "u1", submittedAt: t(3) }, { entryId: "b", userId: "u2", submittedAt: t(1) },
      { entryId: "c", userId: "u1", submittedAt: t(0) }, { entryId: "d", userId: "u3", submittedAt: t(2) },
    ], 2);
    expect(awarded.map((a) => a.entryId)).toEqual(["c", "b"]);
    expect(overCap.map((a) => a.userId)).toEqual(["u3"]);
  });
  it("random draws are reproducible from the seed", () => {
    const items = ["x", "y", "z", "w"].map((entryId) => ({ entryId }));
    expect(seededOrder(items, 42)).toEqual(seededOrder([...items].reverse(), 42));
    expect(seededOrder(items, 42)).not.toEqual(seededOrder(items, 43));
  });
});
