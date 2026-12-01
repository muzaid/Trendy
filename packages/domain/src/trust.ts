/**
 * Milestone 7 — Trust & Safety, policy engine, stories, live and ads rules. Pure functions + request schemas.
 */
import { z } from "zod";
import { COUNTRY_CODES } from "./countries";
import { toMinor } from "./catalog";

const DAY = 86_400_000;

// ───────────────────────────── Moderation ─────────────────────────────

export const MODERATION_TARGETS = ["video", "comment", "message", "conversation", "broadcast", "business", "user", "story", "live_event", "live_message", "ad", "review", "community_post"] as const;
export type ModerationTarget = (typeof MODERATION_TARGETS)[number];

/** Decisions a moderator can take; which apply depends on the target. */
export const MODERATION_ACTIONS = ["dismiss", "approve", "remove", "restrict_account", "suspend_account", "restrict_business", "suspend_business"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const ACTIONS_FOR: Record<ModerationTarget, ModerationAction[]> = {
  video: ["dismiss", "approve", "remove", "restrict_account", "suspend_account", "restrict_business", "suspend_business"],
  comment: ["dismiss", "remove", "restrict_account", "suspend_account"],
  message: ["dismiss", "approve", "remove", "restrict_account", "suspend_account", "restrict_business"],
  conversation: ["dismiss", "restrict_account", "suspend_account", "restrict_business", "suspend_business"],
  broadcast: ["dismiss", "restrict_business", "suspend_business"],
  business: ["dismiss", "restrict_business", "suspend_business"],
  user: ["dismiss", "restrict_account", "suspend_account"],
  story: ["dismiss", "remove", "restrict_business", "suspend_business"],
  live_event: ["dismiss", "remove", "restrict_business", "suspend_business"],
  live_message: ["dismiss", "remove", "restrict_account", "suspend_account"],
  ad: ["dismiss", "remove", "restrict_business", "suspend_business"],
  review: ["dismiss", "approve", "remove", "restrict_account", "suspend_account"],
  community_post: ["dismiss", "remove", "restrict_account", "suspend_account"],
};

export const ACTION_LABEL: Record<ModerationAction, string> = {
  dismiss: "Dismiss — no violation", approve: "Approve — publish", remove: "Remove the content",
  restrict_account: "Restrict the account", suspend_account: "Suspend the account",
  restrict_business: "Restrict the business", suspend_business: "Suspend the business",
};

/** Actions that count as a strike against the owner (and can be appealed). */
export const STRIKE_ACTIONS: ModerationAction[] = ["remove", "restrict_account", "suspend_account", "restrict_business", "suspend_business"];

/** Higher = reviewed first. Safety of minors and fraud jump the queue; volume adds weight. */
export function casePriority(reasons: string[], reportCount: number, automated: boolean): number {
  const base: Record<string, number> = {
    minor_safety: 100, violence: 80, scam_or_fraud: 70, hate_or_harassment: 60, misleading_competition: 50,
    counterfeit: 45, adult_content: 45, intellectual_property: 30, spam: 20, other: 10,
  };
  const top = Math.max(0, ...reasons.map((r) => base[r] ?? (automated ? 25 : 10)));
  return top + Math.min(30, (reportCount - 1) * 5);
}

/** Repeat-offender policy over a rolling 90 days. */
export const STRIKE_POLICY = { windowDays: 90, restrictAt: 3, suspendAt: 5 } as const;
export function escalationFor(activeStrikes: number): "none" | "restrict" | "suspend" {
  if (activeStrikes >= STRIKE_POLICY.suspendAt) return "suspend";
  if (activeStrikes >= STRIKE_POLICY.restrictAt) return "restrict";
  return "none";
}

export const decisionSchema = z.object({
  action: z.enum(MODERATION_ACTIONS),
  policy: z.string().trim().min(3, "Name the policy").max(80),
  note: z.string().trim().min(10, "Explain the decision (shown to the person affected)").max(1000),
});

export const APPEAL_WINDOW_DAYS = 30;
export const appealSchema = z.object({ statement: z.string().trim().min(20, "Tell us why the decision is wrong (at least 20 characters)").max(2000) });
export const appealDecisionSchema = z.object({ outcome: z.enum(["upheld", "overturned"]), note: z.string().trim().min(10).max(1000) });
export function canAppeal(decidedAt: Date, alreadyAppealed: boolean, now: Date) {
  if (alreadyAppealed) return { ok: false as const, reason: "This decision has already been appealed." };
  if (now.getTime() - decidedAt.getTime() > APPEAL_WINDOW_DAYS * DAY) return { ok: false as const, reason: `Appeals must be made within ${APPEAL_WINDOW_DAYS} days.` };
  return { ok: true as const };
}

export const verificationDecisionSchema = z.object({ decision: z.enum(["verified", "rejected"]), note: z.string().trim().min(10).max(1000) });

// ───────────────────────────── Policy engine ─────────────────────────────

export const POLICY_FEATURES = {
  accounts: { label: "Accounts", ageRule: true, help: "Minimum age to create an account." },
  competitions: { label: "Competitions", ageRule: true, help: "Minimum age to enter competitions." },
  "competitions.random_draw": { label: "Random-draw competitions", ageRule: false, help: "Chance-based prizes (lottery/sweepstakes rules)." },
  "competitions.purchase_required": { label: "Purchase-linked entry", ageRule: false, help: "Requiring a purchase to enter." },
  broadcasts: { label: "Business broadcasts", ageRule: false, help: "Marketing announcements (still need opt-in; never to minors)." },
  stories: { label: "Stories", ageRule: false, help: "24-hour business stories." },
  live: { label: "Live events", ageRule: true, help: "Watching live events (18+ events stay 18+)." },
  ads: { label: "Ads", ageRule: true, help: "Showing sponsored placements; minimum viewer age." },
} as const;
export type PolicyFeature = keyof typeof POLICY_FEATURES;
export const POLICY_FEATURE_KEYS = Object.keys(POLICY_FEATURES) as [PolicyFeature, ...PolicyFeature[]];

export const policyUpdateSchema = z.object({
  countryCode: z.enum(COUNTRY_CODES),
  featureKey: z.enum(POLICY_FEATURE_KEYS),
  enabled: z.boolean(),
  minAge: z.number().int().min(13).max(21).nullable().optional(),
  notes: z.string().trim().min(5, "Record why (legal reference, ticket…)").max(500),
});

export interface PolicyRow { countryCode: string; featureKey: string; enabled: boolean; ageRule: { min?: number } | null; policyVersion: number; effectiveAt: Date }
/** Evaluate a feature for a country (latest effective version) and an optional viewer age. Unknown = not allowed. */
export function evaluatePolicy(rows: PolicyRow[], country: string, feature: PolicyFeature, age: number | null, now = new Date()) {
  const row = rows.filter((r) => r.countryCode === country && r.featureKey === feature && r.effectiveAt <= now).sort((a, b) => a.policyVersion - b.policyVersion).at(-1);
  if (!row) return { allowed: false, reason: "not_configured" as const, minAge: null };
  if (!row.enabled) return { allowed: false, reason: "disabled" as const, minAge: row.ageRule?.min ?? null };
  if (age != null && row.ageRule?.min != null && age < row.ageRule.min) return { allowed: false, reason: "under_age" as const, minAge: row.ageRule.min };
  return { allowed: true, reason: null, minAge: row.ageRule?.min ?? null };
}

// ───────────────────────────── MFA ─────────────────────────────

export const MFA = { stepUpMinutes: 30, staffSessionHours: 12, recoveryCodes: 8 } as const;
export const mfaCodeSchema = z.object({ code: z.string().trim().regex(/^(\d{6}|[a-z0-9]{4}-[a-z0-9]{4})$/i, "Enter the 6-digit code (or a recovery code)") });
export const mfaLoginSchema = z.object({ challenge: z.string().min(20).max(200), code: z.string().trim().max(20) });

// ───────────────────────────── Stories ─────────────────────────────

export const STORY_TTL_HOURS = 24;
export const storySchema = z.object({
  mediaAssetId: z.string().uuid(),
  caption: z.string().trim().max(150).default(""),
  sticker: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("product"), productId: z.string().uuid() }),
    z.object({ kind: z.literal("competition"), competitionId: z.string().uuid() }),
    z.object({ kind: z.literal("link"), path: z.string().trim().max(200).regex(/^\/[a-z0-9/_\-?=&%.]*$/i, "Link to a VYBE page") }),
  ]).nullable().default(null),
});
export const isStoryLive = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() < STORY_TTL_HOURS * 3_600_000;

// ───────────────────────────── Live ─────────────────────────────

export const LIVE_STATUSES = ["scheduled", "live", "ended", "cancelled", "stopped"] as const;
export type LiveStatus = (typeof LIVE_STATUSES)[number];
export const SLOW_MODE_OPTIONS = [0, 5, 15, 30, 60] as const;
export const liveEventSchema = z.object({
  title: z.string().trim().min(5).max(100),
  description: z.string().trim().max(1000).default(""),
  scheduledAt: z.string().datetime(),
  ageRestricted: z.boolean().default(false),
  productIds: z.array(z.string().uuid()).max(6).default([]),
  competitionId: z.string().uuid().nullable().default(null),
});
export const liveSettingsSchema = z.object({
  slowModeSeconds: z.number().int().refine((n) => (SLOW_MODE_OPTIONS as readonly number[]).includes(n), "Choose 0, 5, 15, 30 or 60 seconds").optional(),
  blockedKeywords: z.array(z.string().trim().min(2).max(30)).max(50).optional(),
  pinnedProductId: z.string().uuid().nullable().optional(),
});
export const liveChatSchema = z.object({ body: z.string().trim().min(1).max(200) });
export function canTransitionLive(from: LiveStatus, to: LiveStatus) {
  const ok: Record<LiveStatus, LiveStatus[]> = { scheduled: ["live", "cancelled"], live: ["ended", "stopped"], ended: [], cancelled: [], stopped: [] };
  return ok[from].includes(to);
}
/** Keyword filter: whole-word, case-insensitive. */
export function chatBlocked(body: string, keywords: string[]) {
  const text = body.toLowerCase();
  return keywords.some((k) => new RegExp(`(^|\\W)${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`).test(text));
}

// ───────────────────────────── Ads ─────────────────────────────

export const AD_OBJECTIVES = ["views", "profile_visits", "product_traffic", "competition_entries", "conversions"] as const;
export const AD_OBJECTIVE_LABEL: Record<(typeof AD_OBJECTIVES)[number], string> = {
  views: "Video views", profile_visits: "Profile visits", product_traffic: "Product page visits", competition_entries: "Competition entries", conversions: "Purchases (reported)",
};
export const AD_STATUSES = ["in_review", "active", "paused", "rejected", "completed"] as const;
/** v1 pricing: a fixed platform CPM per currency (minor units per 1,000 impressions). Auctions/bidding come later. */
export const AD_CPM_MINOR: Record<string, number> = { USD: 500, GBP: 400, EUR: 450, AED: 1800, PKR: 140000, INR: 40000, BRL: 2500 };
export const AD_LIMITS = { frequencyPerUserPerDay: 3, insertEvery: 5, minBudgetUsdMinor: 2000, minAge: 18 } as const;

export const adCampaignSchema = z.object({
  name: z.string().trim().min(3).max(80),
  objective: z.enum(AD_OBJECTIVES),
  videoId: z.string().uuid(),
  currency: z.enum(Object.keys(AD_CPM_MINOR) as [string, ...string[]]),
  budget: z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 50 or 49.99"),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  countries: z.array(z.enum(COUNTRY_CODES)).min(1, "Choose at least one country").max(7),
  minAge: z.number().int().min(AD_LIMITS.minAge, "Ads are never shown to people under 18").max(65).default(18),
}).superRefine((v, ctx) => {
  const s = new Date(v.startAt).getTime(), e = new Date(v.endAt).getTime();
  if (e <= s) ctx.addIssue({ code: "custom", path: ["endAt"], message: "End after the start" });
  if (e - s > 90 * DAY) ctx.addIssue({ code: "custom", path: ["endAt"], message: "Campaigns can run up to 90 days" });
  const minor = toMinor(v.budget, v.currency);
  if (minor == null || minor <= 0) ctx.addIssue({ code: "custom", path: ["budget"], message: "Enter a budget" });
});

/** Even daily pacing: never spend more than budget / days on any single day. */
export function dailyBudget(totalMinor: number, startAt: Date, endAt: Date) {
  const days = Math.max(1, Math.ceil((endAt.getTime() - startAt.getTime()) / DAY));
  return Math.ceil(totalMinor / days);
}
export function canServe(c: { status: string; startAt: Date; endAt: Date; budgetMinor: number; spentMinor: number; spentTodayMinor: number }, now: Date) {
  if (c.status !== "active") return false;
  if (now < c.startAt || now > c.endAt) return false;
  if (c.spentMinor >= c.budgetMinor) return false;
  return c.spentTodayMinor < dailyBudget(c.budgetMinor, c.startAt, c.endAt);
}
/** Cost of one impression in minor units (fractional; accumulate then round when reporting). */
export const impressionCost = (currency: string) => (AD_CPM_MINOR[currency] ?? 500) / 1000;
