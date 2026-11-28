/**
 * Competition engine — pure rules, no I/O. The API is authoritative and calls these functions;
 * the web app may call them only to preview (e.g. the launch checklist or an eligibility hint).
 *
 * Covers: lifecycle state machines, eligibility, entry requirements, prize risk tiers and required
 * assurance, liability, the launch gate, deterministic scoring with published tie-breaks, and
 * reward allocation (guaranteed participant reward with a hard cap).
 */
import { z } from "zod";
import { ageOn } from "./age";
import { COUNTRY_CODES, getCountry } from "./countries";
import { SUPPORTED_CURRENCIES, toMinor } from "./catalog";

// ───────────────────────────── Lifecycle ─────────────────────────────

export const COMPETITION_STATUSES = [
  "draft", "review_pending", "scheduled", "active", "submission_closed", "judging", "finalized", "archived", "cancelled",
] as const;
export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number];

const TRANSITIONS: Record<CompetitionStatus, CompetitionStatus[]> = {
  draft: ["review_pending", "scheduled", "active", "cancelled"],
  review_pending: ["draft", "scheduled", "active", "cancelled"],
  scheduled: ["active", "cancelled"],
  active: ["submission_closed", "cancelled"],
  submission_closed: ["judging", "cancelled"],
  judging: ["finalized", "cancelled"],
  finalized: ["archived"],
  archived: [],
  cancelled: [],
};

export function canTransition(from: CompetitionStatus, to: CompetitionStatus) {
  return TRANSITIONS[from].includes(to);
}

/** Time-driven transitions (scheduled → active → submission_closed). Returns the status the clock implies. */
export function clockStatus(status: CompetitionStatus, startAt: Date, endAt: Date, now: Date): CompetitionStatus {
  if (status === "scheduled" && now >= startAt) return now >= endAt ? "submission_closed" : "active";
  if (status === "active" && now >= endAt) return "submission_closed";
  return status;
}

export const ENTRY_STATUSES = ["submitted", "under_review", "accepted", "rejected", "withdrawn"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];
const ENTRY_TRANSITIONS: Record<EntryStatus, EntryStatus[]> = {
  submitted: ["under_review", "accepted", "rejected", "withdrawn"],
  under_review: ["accepted", "rejected", "withdrawn"],
  accepted: ["rejected", "withdrawn"], // rejection after acceptance only with a recorded reason (e.g. fraud found)
  rejected: ["accepted"], // appeal upheld
  withdrawn: [],
};
export function canTransitionEntry(from: EntryStatus, to: EntryStatus) {
  return ENTRY_TRANSITIONS[from].includes(to);
}

// ───────────────────────────── Configuration ─────────────────────────────

export const COMPETITION_FORMATS = ["video_challenge", "product_launch", "hashtag_challenge", "review_ugc", "skill_contest"] as const;
export const FORMAT_LABELS: Record<(typeof COMPETITION_FORMATS)[number], string> = {
  video_challenge: "Video challenge",
  product_launch: "Product launch challenge",
  hashtag_challenge: "Hashtag challenge",
  review_ugc: "Review / UGC challenge",
  skill_contest: "Skill contest",
};

/**
 * Judging methods. `jury_rubric` = business judges score a published rubric.
 * `engagement` = ranked by a disclosed objective metric snapshot at close (popularity IS the stated criterion).
 * `random_draw` = chance-based; disabled unless the country policy explicitly allows it.
 */
export const JUDGING_METHODS = ["jury_rubric", "engagement", "random_draw"] as const;
export type JudgingMethod = (typeof JUDGING_METHODS)[number];

export const PRIZE_TYPES = ["physical", "digital", "voucher", "experience", "store_credit", "cash"] as const;
export type PrizeType = (typeof PRIZE_TYPES)[number];
export const PRIZE_TYPE_LABELS: Record<PrizeType, string> = {
  physical: "Physical item", digital: "Digital item / code", voucher: "Voucher or discount", experience: "Experience", store_credit: "Store credit", cash: "Cash",
};

export const FULFILLMENT_METHODS = ["shipping", "digital_code", "email_voucher", "in_person", "payout"] as const;
export const FULFILLMENT_LABELS: Record<(typeof FULFILLMENT_METHODS)[number], string> = {
  shipping: "Tracked shipping", digital_code: "Digital code", email_voucher: "Emailed voucher", in_person: "Redeemed in person", payout: "Payment provider payout",
};

export const TAX_RESPONSIBILITY = ["business", "winner", "not_applicable"] as const;

const money = z.string().trim().regex(/^\d{1,9}(\.\d{1,3})?$/, "Enter an amount like 120.00");

export const rubricCriterionSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{2,24}$/),
  label: z.string().trim().min(2).max(60),
  weight: z.number().int().min(1).max(100),
});

export const eligibilitySchema = z.object({
  minAge: z.number().int().min(13).max(99).default(18),
  maxAge: z.number().int().min(13).max(120).nullable().default(null),
  countries: z.array(z.enum(COUNTRY_CODES)).min(1, "Choose at least one country").max(50),
  minAccountAgeDays: z.number().int().min(0).max(365).default(0),
  mustFollowBusiness: z.boolean().default(false),
  /** Purchase-linked entry — disabled by default; requires the country policy to allow it. */
  requiresPurchase: z.boolean().default(false),
});
export type EligibilityRules = z.infer<typeof eligibilitySchema>;

export const entryRulesSchema = z.object({
  maxEntriesPerPerson: z.number().int().min(1).max(10).default(1),
  requiredHashtag: z.string().trim().toLowerCase().regex(/^[\p{L}\p{N}_]{2,40}$/u, "Letters, numbers and underscores, no #").nullable().default(null),
  requireProductTag: z.boolean().default(false),
  newVideosOnly: z.boolean().default(true),
  minDurationSec: z.number().int().min(1).max(180).default(3),
  maxDurationSec: z.number().int().min(1).max(180).default(180),
  instructions: z.string().trim().min(10, "Tell entrants exactly what to submit").max(2000),
  autoAccept: z.boolean().default(false),
});
export type EntryRules = z.infer<typeof entryRulesSchema>;

export const prizeInputSchema = z.object({
  id: z.string().uuid().optional(),
  kind: z.enum(["rank", "award"]),
  rank: z.number().int().min(1).max(10).nullable().default(null),
  awardName: z.string().trim().max(60).nullable().default(null),
  title: z.string().trim().min(2, "Name the prize").max(120),
  description: z.string().trim().max(1000).default(""),
  prizeType: z.enum(PRIZE_TYPES),
  value: money,
  quantity: z.number().int().min(1).max(100).default(1),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS),
  deliveryDays: z.number().int().min(1).max(120),
  claimWindowDays: z.number().int().min(3).max(90).default(14),
  shipsTo: z.array(z.enum(COUNTRY_CODES)).nullable().default(null),
  taxResponsibility: z.enum(TAX_RESPONSIBILITY),
  restrictions: z.string().trim().max(1000).default(""),
});
export type PrizeInput = z.infer<typeof prizeInputSchema>;

export const participantRewardSchema = z.object({
  title: z.string().trim().min(2, "Name the reward").max(120),
  description: z.string().trim().max(1000).default(""),
  rewardType: z.enum(["voucher", "digital", "physical", "store_credit"]),
  /** Exact, human-readable completion criteria shown before entry. */
  completionCriteria: z.string().trim().min(10, "Explain exactly what earns the reward").max(500),
  unitValue: money,
  cap: z.number().int().min(1, "Set a maximum number of rewards").max(1_000_000),
  /** Quantity the business commits to (must cover the cap). */
  inventoryCommitted: z.number().int().min(0).max(1_000_000),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS),
  deliveryDays: z.number().int().min(1).max(120),
  redeemWithinDays: z.number().int().min(7).max(365).default(60),
  terms: z.string().trim().max(1000).default(""),
});
export type ParticipantRewardInput = z.infer<typeof participantRewardSchema>;

const dateStr = z.string().datetime({ offset: true, message: "Use a valid date and time" });

export const competitionDraftSchema = z.object({
  title: z.string().trim().min(4, "Title is too short").max(100),
  tagline: z.string().trim().max(140).default(""),
  description: z.string().trim().max(5000).default(""),
  format: z.enum(COMPETITION_FORMATS),
  coverAssetId: z.string().uuid().nullable().optional(),
  startAt: dateStr.nullable().optional(),
  endAt: dateStr.nullable().optional(),
  resultsBy: dateStr.nullable().optional(),
  currency: z.enum(SUPPORTED_CURRENCIES),
  judgingMethod: z.enum(JUDGING_METHODS),
  engagementMetric: z.enum(["likes", "views"]).nullable().default(null),
  rubric: z.array(rubricCriterionSchema).max(6).default([]),
  tieBreak: z.literal("earliest_submission").default("earliest_submission"),
  eligibility: eligibilitySchema,
  entryRules: entryRulesSchema,
  prizes: z.array(prizeInputSchema).max(20).default([]),
  participantReward: participantRewardSchema.nullable().default(null),
  linkedProductIds: z.array(z.string().uuid()).max(10).default([]),
});
export type CompetitionDraft = z.infer<typeof competitionDraftSchema>;
export type CompetitionDraftInput = z.input<typeof competitionDraftSchema>;

export const createCompetitionSchema = z.object({
  title: z.string().trim().min(4).max(100),
  format: z.enum(COMPETITION_FORMATS),
});

export const submitCompetitionSchema = z.object({
  confirmations: z.object({
    holdsPrizes: z.literal(true, { message: "Confirm you have (or will fund) every prize and reward" }),
    legalAuthority: z.literal(true, { message: "Confirm you have the legal authority to run this promotion" }),
    rulesAccurate: z.literal(true, { message: "Confirm the rules are accurate and complete" }),
  }),
});

export const enterCompetitionSchema = z.object({
  videoId: z.string().uuid(),
  productId: z.string().uuid().nullable().optional(),
  acceptRules: z.literal(true, { message: "You must accept the official rules" }),
  publicConsent: z.boolean().default(false),
});

export const scoreEntrySchema = z.object({
  scores: z.record(z.string(), z.number().min(0).max(10)),
  comment: z.string().trim().max(500).optional(),
});

// ───────────────────────────── Risk & assurance ─────────────────────────────

/**
 * Indicative FX used ONLY to place prizes into risk tiers (not for display or settlement).
 * Development values; production should use a dated rate source.
 */
export const RISK_FX_TO_USD: Record<string, number> = { USD: 1, GBP: 1.27, EUR: 1.08, AED: 0.2723, PKR: 0.0036, INR: 0.012, BRL: 0.18 };

export type RiskTier = "low" | "medium" | "high";
export type AssuranceRequirement = "declaration" | "evidence_and_review";

export function usdValue(valueMinor: number, currency: string) {
  return (valueMinor / 100) * (RISK_FX_TO_USD[currency] ?? 1);
}

/** Risk tier for one prize line (unit value × quantity). Cash is never low-risk. */
export function prizeRiskTier(prizeType: PrizeType | string, totalValueMinor: number, currency: string): RiskTier {
  const usd = usdValue(totalValueMinor, currency);
  if (prizeType === "cash") return usd >= 500 ? "high" : "medium";
  if (usd >= 1000) return "high";
  if (usd >= 100) return "medium";
  return "low";
}

/** Low risk: business declaration. Medium/high: evidence (invoice, inventory proof, funding) + platform review. */
export function requiredAssurance(tier: RiskTier): AssuranceRequirement {
  return tier === "low" ? "declaration" : "evidence_and_review";
}

export interface LiabilityLine { label: string; quantity: number; unitMinor: number; totalMinor: number; tier: RiskTier }

export function liability(prizes: { title: string; rank: number | null; awardName: string | null; prizeType: string; valueMinor: number; quantity: number }[], reward: { title: string; unitValueMinor: number; cap: number; rewardType: string } | null, currency: string) {
  const lines: LiabilityLine[] = prizes.map((p) => {
    const total = p.valueMinor * p.quantity;
    return { label: p.rank ? `${ordinal(p.rank)} place — ${p.title}` : `${p.awardName ?? "Award"} — ${p.title}`, quantity: p.quantity, unitMinor: p.valueMinor, totalMinor: total, tier: prizeRiskTier(p.prizeType, total, currency) };
  });
  if (reward) {
    const total = reward.unitValueMinor * reward.cap;
    lines.push({ label: `Every eligible finisher — ${reward.title}`, quantity: reward.cap, unitMinor: reward.unitValueMinor, totalMinor: total, tier: prizeRiskTier(reward.rewardType === "physical" ? "physical" : "voucher", total, currency) });
  }
  const totalMinor = lines.reduce((s, l) => s + l.totalMinor, 0);
  const order: RiskTier[] = ["low", "medium", "high"];
  const overallTier = lines.reduce<RiskTier>((t, l) => (order.indexOf(l.tier) > order.indexOf(t) ? l.tier : t), "low");
  return { lines, totalMinor, overallTier };
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

// ───────────────────────────── Launch gate ─────────────────────────────

export interface CountryPolicy {
  country: string;
  competitionsEnabled: boolean;
  minAge: number;
  randomDrawAllowed: boolean;
  purchaseRequiredAllowed: boolean;
}

export interface LaunchIssue { code: string; field: string; message: string }

export interface LaunchInput {
  draft: CompetitionDraft;
  now: Date;
  policies: CountryPolicy[];
  /** Assurance state per prize index and for the reward ("declared" happens via confirmations at submit). */
  assurance: { prizes: ("none" | "evidence_submitted" | "verified" | "rejected")[]; reward: "none" | "evidence_submitted" | "verified" | "rejected" };
  /** Products linked/required must belong to the business and be live. */
  validProductIds: string[];
}

const MIN_DURATION_MS = 60 * 60 * 1000;
const MAX_DURATION_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Everything that must be true before a competition can leave draft. Returns blocking issues
 * (empty = ready) plus what assurance the platform must review.
 */
export function launchCheck({ draft: d, now, policies, assurance, validProductIds }: LaunchInput) {
  const issues: LaunchIssue[] = [];
  const add = (code: string, field: string, message: string) => issues.push({ code, field, message });

  // Schedule
  const start = d.startAt ? new Date(d.startAt) : null;
  const end = d.endAt ? new Date(d.endAt) : null;
  const results = d.resultsBy ? new Date(d.resultsBy) : null;
  if (!start) add("schedule.start_missing", "startAt", "Set a start date and time.");
  if (!end) add("schedule.end_missing", "endAt", "Set an end date and time.");
  if (start && end) {
    if (end.getTime() - start.getTime() < MIN_DURATION_MS) add("schedule.too_short", "endAt", "Competitions must run for at least 1 hour.");
    if (end.getTime() - start.getTime() > MAX_DURATION_MS) add("schedule.too_long", "endAt", "Competitions can run for up to 90 days.");
    if (end <= now) add("schedule.end_past", "endAt", "The end date is in the past.");
  }
  if (start && start.getTime() < now.getTime() - 5 * 60 * 1000) add("schedule.start_past", "startAt", "The start date is in the past.");
  if (!results) add("schedule.results_missing", "resultsBy", "Tell entrants when results will be announced.");
  else if (end && results.getTime() < end.getTime()) add("schedule.results_before_end", "resultsBy", "Results can't be announced before entries close.");
  else if (end && results.getTime() - end.getTime() > 30 * 24 * 3600 * 1000) add("schedule.results_too_late", "resultsBy", "Announce results within 30 days of closing.");

  // Description & entry instructions
  if (d.description.trim().length < 40) add("content.description", "description", "Describe the competition in at least 40 characters.");

  // Judging
  if (d.judgingMethod === "jury_rubric") {
    if (d.rubric.length < 1) add("judging.rubric_missing", "rubric", "Add at least one judging criterion.");
    const keys = new Set(d.rubric.map((r) => r.key));
    if (keys.size !== d.rubric.length) add("judging.rubric_duplicate", "rubric", "Each criterion needs a unique name.");
  }
  if (d.judgingMethod === "engagement" && !d.engagementMetric) add("judging.metric_missing", "engagementMetric", "Choose the metric that decides the winners.");

  // Eligibility vs country policy
  const e = d.eligibility;
  if (e.maxAge !== null && e.maxAge < e.minAge) add("eligibility.age_range", "eligibility.maxAge", "Maximum age is below the minimum age.");
  for (const code of e.countries) {
    const p = policies.find((x) => x.country === code);
    const name = getCountry(code)?.name ?? code;
    if (!p || !p.competitionsEnabled) { add("policy.country_disabled", "eligibility.countries", `Competitions aren't available in ${name}.`); continue; }
    if (e.minAge < p.minAge) add("policy.min_age", "eligibility.minAge", `${name} requires entrants to be at least ${p.minAge}.`);
    if (d.judgingMethod === "random_draw" && !p.randomDrawAllowed) add("policy.random_draw", "judgingMethod", `Random draws aren't permitted in ${name} without legal review.`);
    if (e.requiresPurchase && !p.purchaseRequiredAllowed) add("policy.purchase_required", "eligibility.requiresPurchase", `Purchase-linked entry isn't permitted in ${name}.`);
  }

  // Entry rules
  const r = d.entryRules;
  if (r.minDurationSec > r.maxDurationSec) add("entry.duration", "entryRules.minDurationSec", "Minimum video length is longer than the maximum.");
  if (d.format === "hashtag_challenge" && !r.requiredHashtag) add("entry.hashtag_missing", "entryRules.requiredHashtag", "Hashtag challenges need a required hashtag.");
  if ((d.format === "product_launch" || r.requireProductTag) && d.linkedProductIds.length === 0) add("entry.products_missing", "linkedProductIds", "Link at least one product entrants should feature.");
  for (const id of d.linkedProductIds) if (!validProductIds.includes(id)) add("entry.product_invalid", "linkedProductIds", "A linked product isn't a live product from your catalog.");

  // Prizes
  const ranks = d.prizes.filter((p) => p.kind === "rank");
  if (ranks.length === 0) add("prizes.none", "prizes", "Add at least a 1st-place prize.");
  const rankNums = ranks.map((p) => p.rank ?? 0).sort((a, b) => a - b);
  if (new Set(rankNums).size !== rankNums.length) add("prizes.rank_duplicate", "prizes", "Each place can only have one prize line.");
  rankNums.forEach((n, i) => { if (n !== i + 1) add("prizes.rank_gap", "prizes", "Places must start at 1st and have no gaps (1st, 2nd, 3rd…)."); });
  d.prizes.forEach((p, i) => {
    if (p.kind === "rank" && !p.rank) add("prizes.rank_missing", `prizes.${i}.rank`, "Choose the place this prize is for.");
    if (p.kind === "award" && !p.awardName) add("prizes.award_name", `prizes.${i}.awardName`, "Name this award (e.g. “Best storytelling”).");
    const minor = toMinor(p.value, d.currency);
    if (minor === null) add("prizes.value", `prizes.${i}.value`, `Enter a valid value in ${d.currency}.`);
    else if (minor <= 0) add("prizes.value_zero", `prizes.${i}.value`, "Declare the prize's approximate value.");
    if (p.prizeType === "cash" && p.fulfillmentMethod !== "payout") add("prizes.cash_payout", `prizes.${i}.fulfillmentMethod`, "Cash prizes must be paid through the payment provider.");
    if (p.prizeType === "physical" && p.fulfillmentMethod === "shipping" && p.shipsTo) {
      const missing = e.countries.filter((c) => !p.shipsTo!.includes(c));
      if (missing.length) add("prizes.shipping_gap", `prizes.${i}.shipsTo`, `“${p.title}” doesn't ship to every eligible country (${missing.map((c) => getCountry(c)?.name ?? c).join(", ")}).`);
    }
    if (!p.description.trim() && !p.restrictions.trim()) add("prizes.terms", `prizes.${i}.description`, `Describe “${p.title}” so winners know exactly what they get.`);
  });
  // Rank prizes need enough eligible winners: nothing to check pre-launch.

  // Guaranteed participant reward (optional, but if present it must be fully specified and funded)
  const pr = d.participantReward;
  if (pr) {
    if (pr.inventoryCommitted < pr.cap) add("reward.inventory_short", "participantReward.inventoryCommitted", `Committed inventory (${pr.inventoryCommitted}) must cover the cap (${pr.cap}).`);
    const minor = toMinor(pr.unitValue, d.currency);
    if (minor === null) add("reward.value", "participantReward.unitValue", `Enter a valid value in ${d.currency}.`);
  }

  // Assurance by risk tier
  const lia = liability(
    d.prizes.map((p) => ({ title: p.title, rank: p.rank, awardName: p.awardName, prizeType: p.prizeType, valueMinor: toMinor(p.value, d.currency) ?? 0, quantity: p.quantity })),
    pr ? { title: pr.title, unitValueMinor: toMinor(pr.unitValue, d.currency) ?? 0, cap: pr.cap, rewardType: pr.rewardType } : null,
    d.currency,
  );
  const needsReview: { target: string; label: string; tier: RiskTier; state: string }[] = [];
  d.prizes.forEach((p, i) => {
    const line = lia.lines[i]!;
    if (requiredAssurance(line.tier) === "evidence_and_review") {
      const state = assurance.prizes[i] ?? "none";
      needsReview.push({ target: `prize:${i}`, label: line.label, tier: line.tier, state });
      if (state === "none") add("assurance.evidence_missing", `prizes.${i}.assurance`, `Upload proof for “${p.title}” (${line.tier}-value prize): an invoice, inventory photo or funding confirmation.`);
      if (state === "rejected") add("assurance.rejected", `prizes.${i}.assurance`, `Assurance for “${p.title}” was rejected. Upload new evidence.`);
    }
  });
  if (pr) {
    const line = lia.lines.at(-1)!;
    if (requiredAssurance(line.tier) === "evidence_and_review") {
      needsReview.push({ target: "reward", label: line.label, tier: line.tier, state: assurance.reward });
      if (assurance.reward === "none") add("assurance.reward_evidence_missing", "participantReward.assurance", `Upload proof that the ${pr.cap.toLocaleString("en")} participant rewards are funded or in stock.`);
      if (assurance.reward === "rejected") add("assurance.reward_rejected", "participantReward.assurance", "Reward assurance was rejected. Upload new evidence.");
    }
  }

  return {
    ready: issues.length === 0,
    issues,
    liability: lia,
    /** True when platform review is required before the competition can go live. */
    requiresReview: needsReview.some((n) => n.state !== "verified"),
    reviewItems: needsReview,
  };
}

// ───────────────────────────── Eligibility (server-side, re-checked before award) ─────────────────────────────

export interface Entrant {
  userId: string;
  birthDate: Date;
  country: string;
  accountCreatedAt: Date;
  status: string;
  followsBusiness: boolean;
  isBusinessMember: boolean;
  activeEntries: number;
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: { code: string; message: string }[];
  snapshot: { age: number; country: string; accountAgeDays: number; followsBusiness: boolean; checkedAt: string };
}

export function evaluateEligibility(rules: { eligibility: EligibilityRules; entryRules: Pick<EntryRules, "maxEntriesPerPerson"> }, u: Entrant, now: Date): EligibilityResult {
  const reasons: { code: string; message: string }[] = [];
  const age = ageOn(u.birthDate, now);
  const accountAgeDays = Math.floor((now.getTime() - u.accountCreatedAt.getTime()) / 86_400_000);
  const e = rules.eligibility;
  if (u.status !== "active") reasons.push({ code: "account_restricted", message: "Your account can't enter competitions right now." });
  if (u.isBusinessMember) reasons.push({ code: "team_member", message: "Members of the sponsoring business's team can't enter." });
  if (!e.countries.includes(u.country)) reasons.push({ code: "country", message: `Open to residents of ${e.countries.map((c) => getCountry(c)?.name ?? c).join(", ")} only.` });
  if (age < e.minAge) reasons.push({ code: "too_young", message: `You must be at least ${e.minAge}.` });
  if (e.maxAge !== null && age > e.maxAge) reasons.push({ code: "too_old", message: `Open to entrants aged up to ${e.maxAge}.` });
  if (accountAgeDays < e.minAccountAgeDays) reasons.push({ code: "account_too_new", message: `Your VYBE account must be at least ${e.minAccountAgeDays} days old.` });
  if (e.mustFollowBusiness && !u.followsBusiness) reasons.push({ code: "must_follow", message: "Follow the sponsoring business to enter." });
  if (u.activeEntries >= rules.entryRules.maxEntriesPerPerson) reasons.push({ code: "entry_limit", message: `You've reached the limit of ${rules.entryRules.maxEntriesPerPerson} entr${rules.entryRules.maxEntriesPerPerson === 1 ? "y" : "ies"}.` });
  return { eligible: reasons.length === 0, reasons, snapshot: { age, country: u.country, accountAgeDays, followsBusiness: u.followsBusiness, checkedAt: now.toISOString() } };
}

/** Checks the submitted video against the entry requirements. */
export function checkEntryVideo(r: EntryRules, v: { ownerMatches: boolean; published: boolean; public: boolean; approved: boolean; createdAt: Date; durationMs: number | null; hashtags: string[] }, competitionStart: Date, productOk: boolean) {
  const problems: { code: string; message: string }[] = [];
  if (!v.ownerMatches) problems.push({ code: "not_owner", message: "You can only enter your own videos." });
  if (!v.published || !v.public) problems.push({ code: "not_public", message: "The video must be published and visible to everyone." });
  if (!v.approved) problems.push({ code: "in_review", message: "This video is still in review." });
  if (r.newVideosOnly && v.createdAt < competitionStart) problems.push({ code: "too_old", message: "Only videos posted after the competition started can be entered." });
  if (v.durationMs !== null && (v.durationMs < r.minDurationSec * 1000 || v.durationMs > r.maxDurationSec * 1000)) {
    problems.push({ code: "duration", message: `Videos must be ${r.minDurationSec}–${r.maxDurationSec} seconds long.` });
  }
  if (r.requiredHashtag && !v.hashtags.includes(r.requiredHashtag)) problems.push({ code: "hashtag", message: `Include #${r.requiredHashtag} in your caption.` });
  if (r.requireProductTag && !productOk) problems.push({ code: "product", message: "Choose which of the featured products your video shows." });
  return problems;
}

// ───────────────────────────── Scoring & results ─────────────────────────────

/** Weighted rubric score normalised to 0–100. Each criterion is scored 0–10 by each judge; judges are averaged. */
export function rubricScore(rubric: { key: string; weight: number }[], judgeScores: Record<string, number>[]): number | null {
  if (!judgeScores.length || !rubric.length) return null;
  const totalWeight = rubric.reduce((s, c) => s + c.weight, 0);
  const perJudge = judgeScores.map((js) => rubric.reduce((s, c) => s + (Math.max(0, Math.min(10, js[c.key] ?? 0)) / 10) * c.weight, 0) / totalWeight * 100);
  return Math.round((perJudge.reduce((a, b) => a + b, 0) / perJudge.length) * 100) / 100;
}

export interface RankableEntry { entryId: string; userId: string; score: number; submittedAt: Date }

/**
 * Deterministic ranking: score desc, then the published tie-break (earliest submission), then entry id.
 * One rank prize per person (a person's best entry counts).
 */
export function rankEntries(entries: RankableEntry[]): (RankableEntry & { rank: number })[] {
  const sorted = [...entries].sort((a, b) => b.score - a.score || a.submittedAt.getTime() - b.submittedAt.getTime() || a.entryId.localeCompare(b.entryId));
  const seen = new Set<string>();
  const out: (RankableEntry & { rank: number })[] = [];
  for (const e of sorted) {
    if (seen.has(e.userId)) continue;
    seen.add(e.userId);
    out.push({ ...e, rank: out.length + 1 });
  }
  return out;
}

/**
 * Auditable random draw: a seeded, reproducible shuffle (mulberry32 over a SHA-256-derived seed computed by the caller).
 * Only used where policy permits.
 */
export function seededOrder<T extends { entryId: string }>(items: T[], seed: number): T[] {
  let s = seed >>> 0;
  const rnd = () => { s += 0x6d2b79f5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const arr = [...items].sort((a, b) => a.entryId.localeCompare(b.entryId));
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j]!, arr[i]!]; }
  return arr;
}

/**
 * Guaranteed participant reward allocation: every ACCEPTED entrant (one per person) qualifies, in order of
 * their first accepted submission, up to the cap. Beyond the cap nobody is promised a reward — the cap is shown before entry.
 */
export function allocateParticipantRewards(accepted: { entryId: string; userId: string; submittedAt: Date }[], cap: number) {
  const byUser = new Map<string, { entryId: string; userId: string; submittedAt: Date }>();
  for (const e of [...accepted].sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime() || a.entryId.localeCompare(b.entryId))) {
    if (!byUser.has(e.userId)) byUser.set(e.userId, e);
  }
  const ordered = [...byUser.values()];
  return { awarded: ordered.slice(0, cap), overCap: ordered.slice(cap) };
}

/** Plain-language official rules generated from the configuration (shown before entry; versioned). */
export function officialRules(d: CompetitionDraft, sponsor: string): string[] {
  const countries = d.eligibility.countries.map((c) => getCountry(c)?.name ?? c).join(", ");
  const lines = [
    `Sponsor: ${sponsor}. VYBE BUSINESS hosts this competition but is not the sponsor; the sponsor is responsible for awarding prizes.`,
    `Eligibility: open to residents of ${countries} aged ${d.eligibility.minAge}${d.eligibility.maxAge ? `–${d.eligibility.maxAge}` : "+"}${d.eligibility.minAccountAgeDays ? ` with a VYBE account at least ${d.eligibility.minAccountAgeDays} days old` : ""}. Members of the sponsor's team cannot enter.`,
    `Entry period: ${d.startAt ? new Date(d.startAt).toUTCString() : "TBC"} to ${d.endAt ? new Date(d.endAt).toUTCString() : "TBC"}. Results by ${d.resultsBy ? new Date(d.resultsBy).toUTCString() : "TBC"}.`,
    `How to enter: ${d.entryRules.instructions}${d.entryRules.requiredHashtag ? ` Include #${d.entryRules.requiredHashtag} in your caption.` : ""} Up to ${d.entryRules.maxEntriesPerPerson} entr${d.entryRules.maxEntriesPerPerson === 1 ? "y" : "ies"} per person; videos must be ${d.entryRules.minDurationSec}–${d.entryRules.maxDurationSec} seconds${d.entryRules.newVideosOnly ? " and posted during the entry period" : ""}.`,
    `No purchase necessary.${d.eligibility.requiresPurchase ? " (Purchase requirement applies where legally permitted.)" : ""}`,
    d.judgingMethod === "jury_rubric"
      ? `Judging: the sponsor's judges score each accepted entry on ${d.rubric.map((r) => `${r.label} (${r.weight}%)`).join(", ")}. Ties are broken by the earliest submission.`
      : d.judgingMethod === "engagement"
        ? `Judging: winners are the accepted entries with the most ${d.engagementMetric} when entries close. Popularity is the stated criterion. Ties are broken by the earliest submission. Manipulated engagement is disqualified.`
        : "Winners are drawn at random from accepted entries using an auditable, reproducible method.",
    "One rank prize per person. Entries may be rejected for breaking these rules or VYBE's community guidelines; rejected entrants are told why.",
    ...d.prizes.map((p) => `${p.kind === "rank" ? `${ordinal(p.rank ?? 0)} place` : p.awardName}: ${p.title}${p.quantity > 1 ? ` (×${p.quantity})` : ""}, approx. value ${p.value} ${d.currency}. ${FULFILLMENT_LABELS[p.fulfillmentMethod]} within ${p.deliveryDays} days of a valid claim; claim within ${p.claimWindowDays} days or the prize passes to the next eligible entrant. Taxes and fees: ${p.taxResponsibility === "business" ? "paid by the sponsor" : p.taxResponsibility === "winner" ? "the winner's responsibility" : "not applicable"}.${p.restrictions ? ` ${p.restrictions}` : ""}`),
    d.participantReward
      ? `Every eligible finisher: ${d.participantReward.title}. Qualifies: ${d.participantReward.completionCriteria} Limited to the first ${d.participantReward.cap.toLocaleString("en")} qualifying entrants (one per person), delivered within ${d.participantReward.deliveryDays} days, redeem within ${d.participantReward.redeemWithinDays} days.${d.participantReward.terms ? ` ${d.participantReward.terms}` : ""}`
      : "There is no participation reward in this competition.",
    "Winners are notified privately first. Winners' names are only published with their consent.",
  ];
  return lines;
}
