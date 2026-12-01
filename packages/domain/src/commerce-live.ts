/**
 * Expansion X5: commerce, ads and live.
 * - The Smart Campaign Builder (goals, call to action, interests, schedule, labelled estimates, launch confirmation).
 * - Signed conversion postbacks and the conversion metrics built on them.
 * - Live shopping upgrades: broadcast types, disclosures, multiple pins, captions and replays.
 * Everything here is pure, so the API and the tests share one definition of each rule.
 */
import { z } from "zod";
import { isTimeZone } from "./business-tools";
import { SUPPORTED_CURRENCIES, toMinor } from "./catalog";
import { COUNTRY_CODES } from "./countries";
import { AD_CPM_MINOR, AD_LIMITS, AD_OBJECTIVES } from "./trust";

const DAY = 86_400_000;

// ───────────────────────────── Smart Campaign Builder ─────────────────────────────

export type AdGoal = (typeof AD_OBJECTIVES)[number];
export const AD_GOAL_INFO: Record<AdGoal, { label: string; help: string; destination: "profile" | "product" | "competition"; ctas: AdCta[] }> = {
  views: { label: "More video views", help: "Show your video to more people. Clicks go to your business page.", destination: "profile", ctas: ["learn_more", "visit_profile"] },
  profile_visits: { label: "More profile visits", help: "Bring people to your business page so they can follow you.", destination: "profile", ctas: ["visit_profile", "learn_more"] },
  product_traffic: { label: "Product page visits", help: "Send people to one product or service page on VYBE.", destination: "product", ctas: ["shop_now", "learn_more", "book_now"] },
  competition_entries: { label: "Competition entries", help: "Promote one of your open competitions.", destination: "competition", ctas: ["enter_now", "learn_more"] },
  conversions: {
    label: "Purchases (reported by your store)", destination: "product", ctas: ["shop_now", "book_now"],
    help: "Send people to a product and count purchases your store reports back to VYBE with a signed postback. You need a postback key first.",
  },
};

export const AD_CTAS = ["learn_more", "visit_profile", "shop_now", "book_now", "enter_now"] as const;
export type AdCta = (typeof AD_CTAS)[number];
export const AD_CTA_LABEL: Record<AdCta, string> = {
  learn_more: "Learn more", visit_profile: "Visit profile", shop_now: "Shop now", book_now: "Book now", enter_now: "Enter now",
};

/** Ad formats. A product video shows a product card under the video; both are labelled "Sponsored". */
export const AD_FORMATS = ["video", "product_video"] as const;
export type AdFormat = (typeof AD_FORMATS)[number];
export const AD_FORMAT_LABEL: Record<AdFormat, string> = { video: "Video", product_video: "Video with product card" };

export const AD_BUILDER_LIMITS = { maxInterests: 5, attributionDays: [1, 7, 28] as const, minAudience: 100 } as const;
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const campaignScheduleSchema = z.object({
  /** Days of the week (0 = Sunday) in the campaign's time zone. */
  days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day").max(7).transform((d) => [...new Set(d)].sort()),
  startHour: z.number().int().min(0).max(23),
  endHour: z.number().int().min(1).max(24),
  timeZone: z.string().trim().min(1).max(64).refine(isTimeZone, "Unknown time zone"),
}).refine((s) => s.endHour > s.startHour, { path: ["endHour"], message: "End after the start hour" });
export type CampaignSchedule = z.infer<typeof campaignScheduleSchema>;

/** Weekday, hour and local date of a moment in a time zone. */
export function localParts(d: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { weekday: WEEKDAYS.indexOf(get("weekday") as (typeof WEEKDAYS)[number]), hour: Number(get("hour")) % 24, date: `${get("year")}-${get("month")}-${get("day")}` };
}

/** Is the campaign allowed to deliver at this moment? No schedule = any time between its start and end. */
export function inSchedule(schedule: CampaignSchedule | null | undefined, now: Date) {
  if (!schedule) return true;
  const p = localParts(now, schedule.timeZone);
  return schedule.days.includes(p.weekday) && p.hour >= schedule.startHour && p.hour < schedule.endHour;
}

/** How many local days between start and end have at least one scheduled hour (used for even pacing). */
export function activeDays(schedule: CampaignSchedule | null | undefined, startAt: Date, endAt: Date) {
  if (!schedule) return Math.max(1, Math.ceil((endAt.getTime() - startAt.getTime()) / DAY));
  const days = new Set<string>();
  for (let t = startAt.getTime(); t < endAt.getTime(); t += 3_600_000) {
    const d = new Date(t);
    if (inSchedule(schedule, d)) days.add(localParts(d, schedule.timeZone).date);
  }
  return days.size;
}

/** Daily spending cap: the budget spread evenly over the days the campaign can deliver. */
export function scheduledDailyBudget(totalMinor: number, schedule: CampaignSchedule | null | undefined, startAt: Date, endAt: Date) {
  return Math.ceil(totalMinor / Math.max(1, activeDays(schedule, startAt, endAt)));
}

const money = z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 50 or 49.99");

/** The builder's targeting and settings (shared by the estimate and the launch). */
export const campaignDraftSchema = z.object({
  name: z.string().trim().min(3).max(80),
  objective: z.enum(AD_OBJECTIVES),
  format: z.enum(AD_FORMATS).default("video"),
  cta: z.enum(AD_CTAS),
  videoId: z.string().uuid(),
  productId: z.string().uuid().nullable().default(null),
  competitionId: z.string().uuid().nullable().default(null),
  currency: z.enum(Object.keys(AD_CPM_MINOR) as [string, ...string[]]),
  budget: money,
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  countries: z.array(z.enum(COUNTRY_CODES)).min(1, "Choose at least one country").max(7),
  minAge: z.number().int().min(AD_LIMITS.minAge, "Ads are never shown to people under 18").max(65).default(18),
  /** Category slugs people chose as interests themselves. Empty = everyone who matches the rest. */
  interests: z.array(z.string().trim().min(1).max(60)).max(AD_BUILDER_LIMITS.maxInterests, `Choose up to ${AD_BUILDER_LIMITS.maxInterests} interests`).default([]),
  schedule: campaignScheduleSchema.nullable().default(null),
  attributionDays: z.number().int().refine((n) => (AD_BUILDER_LIMITS.attributionDays as readonly number[]).includes(n), "Choose 1, 7 or 28 days").default(7),
}).superRefine((v, ctx) => {
  const s = new Date(v.startAt).getTime(), e = new Date(v.endAt).getTime();
  if (e <= s) ctx.addIssue({ code: "custom", path: ["endAt"], message: "End after the start" });
  if (e - s > 90 * DAY) ctx.addIssue({ code: "custom", path: ["endAt"], message: "Campaigns can run up to 90 days" });
  const minor = toMinor(v.budget, v.currency);
  if (minor == null || minor <= 0) ctx.addIssue({ code: "custom", path: ["budget"], message: "Enter a budget" });
  const goal = AD_GOAL_INFO[v.objective];
  if (!goal.ctas.includes(v.cta)) ctx.addIssue({ code: "custom", path: ["cta"], message: `For this goal, choose ${goal.ctas.map((c) => `“${AD_CTA_LABEL[c]}”`).join(" or ")}` });
  if (goal.destination === "product" && !v.productId) ctx.addIssue({ code: "custom", path: ["productId"], message: "Choose the product or service people will see" });
  if (goal.destination === "competition" && !v.competitionId) ctx.addIssue({ code: "custom", path: ["competitionId"], message: "Choose the competition to promote" });
  if (v.format === "product_video" && !v.productId) ctx.addIssue({ code: "custom", path: ["productId"], message: "A product card needs a product" });
});
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;

/**
 * Launch = the draft plus an explicit confirmation of the exact amount and currency, and a client request id so a
 * double-submit creates one campaign.
 */
export const campaignLaunchSchema = z.object({
  draft: campaignDraftSchema,
  confirm: z.object({
    budget: money,
    currency: z.string().length(3),
    accepted: z.literal(true, { error: "Confirm the budget and the review rules to launch" }),
  }),
  requestId: z.string().uuid(),
}).superRefine((v, ctx) => {
  if (toMinor(v.confirm.budget, v.confirm.currency) !== toMinor(v.draft.budget, v.draft.currency) || v.confirm.currency !== v.draft.currency) {
    ctx.addIssue({ code: "custom", path: ["confirm", "budget"], message: "The confirmed budget doesn't match the campaign. Review it again." });
  }
});

/** Audience sizes are shown as ranges so nobody can count a handful of people. */
export function audienceRange(n: number) {
  if (n < AD_BUILDER_LIMITS.minAudience) return "Fewer than 100";
  if (n < 1_000) return "100–1,000";
  if (n < 10_000) return "1,000–10,000";
  if (n < 100_000) return "10,000–100,000";
  return "100,000+";
}

export interface CampaignHistory { impressions: number; clicks: number; conversions: number }

/**
 * Labelled estimates. Impressions are exact arithmetic (fixed price). Audience is a count of eligible accounts
 * today, shown as a range. Clicks and purchases are only estimated from this business's own past results; with
 * too little history there is no estimate (never an invented benchmark).
 */
export function campaignEstimate(i: { budgetMinor: number; cpmMinor: number; audience: number; activeDays: number; history: CampaignHistory }) {
  const impressionsMax = i.budgetMinor > 0 ? Math.floor((i.budgetMinor / i.cpmMinor) * 1000) : 0;
  const capacity = i.audience * AD_LIMITS.frequencyPerUserPerDay * Math.max(1, i.activeDays);
  const deliverable = Math.min(impressionsMax, capacity);
  const range = (rate: number) => ({ low: Math.floor(deliverable * rate * 0.5), high: Math.ceil(deliverable * rate * 1.5) });
  const ctr = i.history.impressions >= 1_000 ? i.history.clicks / i.history.impressions : null;
  const cvr = i.history.clicks >= 100 ? i.history.conversions / i.history.clicks : null;
  return {
    impressionsMax,
    audience: audienceRange(i.audience),
    audienceTooSmall: i.audience < AD_BUILDER_LIMITS.minAudience,
    mayUnderdeliver: capacity < impressionsMax,
    activeDays: i.activeDays,
    clicks: ctr != null ? range(ctr) : null,
    clicksBasis: ctr != null ? `Based on your past click rate (${(ctr * 100).toFixed(1)}%)` : "Not enough history yet (needs 1,000 impressions on earlier campaigns)",
    conversions: ctr != null && cvr != null ? { low: Math.floor(range(ctr).low * cvr), high: Math.ceil(range(ctr).high * cvr) } : null,
    conversionsBasis: cvr != null ? `Based on your past purchase rate (${(cvr * 100).toFixed(1)}% of clicks)` : "Not enough history yet (needs 100 clicks on earlier campaigns)",
    note: "Estimates, not a guarantee. Delivery depends on who opens VYBE, review and pacing.",
  };
}

/** Minimum volumes before a rate is shown (small numbers swing wildly and can identify people). */
export const RESULT_THRESHOLDS = { ctrImpressions: 100, rateClicks: 20 } as const;

export function campaignMetrics(c: { impressions: number; clicks: number; conversions: number; conversionValueMinor: number; spentMinor: number }) {
  const pct = (a: number, b: number) => Math.round((a / b) * 1000) / 10;
  return {
    ctr: c.impressions >= RESULT_THRESHOLDS.ctrImpressions ? pct(c.clicks, c.impressions) : null,
    conversionRate: c.clicks >= RESULT_THRESHOLDS.rateClicks ? pct(c.conversions, c.clicks) : null,
    costPerClickMinor: c.clicks >= RESULT_THRESHOLDS.rateClicks ? Math.round(c.spentMinor / c.clicks) : null,
    costPerConversionMinor: c.conversions > 0 ? Math.round(c.spentMinor / c.conversions) : null,
    /** Reported purchase value per unit of spend (only meaningful in the campaign's currency). */
    returnOnSpend: c.conversions > 0 && c.spentMinor > 0 ? Math.round((c.conversionValueMinor / c.spentMinor) * 100) / 100 : null,
  };
}

// ───────────────────────────── Conversions ─────────────────────────────

export const AD_CLICK_ID = /^vc_[0-9a-f]{24}$/;
export const adConversionSchema = z.object({
  clickId: z.string().trim().regex(AD_CLICK_ID, "Unknown click id"),
  orderRef: z.string().trim().min(1).max(80),
  event: z.enum(["purchase", "refund"]),
  amountMinor: z.number().int().min(1).max(100_000_000),
  currency: z.enum(SUPPORTED_CURRENCIES),
  /** When the purchase or refund happened (ISO). */
  occurredAt: z.string().datetime({ offset: true }),
});
export type AdConversionInput = z.infer<typeof adConversionSchema>;

/** A purchase counts if it happened after the click and within the campaign's attribution window. */
export function conversionWindowCheck(clickedAt: Date, occurredAt: Date, attributionDays: number, now: Date) {
  if (occurredAt.getTime() > now.getTime() + 5 * 60_000) return { ok: false as const, reason: "The purchase time is in the future" };
  if (occurredAt < clickedAt) return { ok: false as const, reason: "The purchase happened before the ad click" };
  if (occurredAt.getTime() - clickedAt.getTime() > attributionDays * DAY) return { ok: false as const, reason: `Outside the ${attributionDays}-day attribution window` };
  return { ok: true as const };
}

export const CONVERSION_NOTE = "Purchases are reported by your store through signed postbacks. VYBE can't see sales on your website on its own, so only reported, signed events count.";

// ───────────────────────────── Live shopping ─────────────────────────────

export const LIVE_BROADCAST_TYPES = ["general", "shopping", "launch", "q_and_a", "tutorial", "behind_the_scenes", "competition"] as const;
export type LiveBroadcastType = (typeof LIVE_BROADCAST_TYPES)[number];
export const LIVE_BROADCAST_LABEL: Record<LiveBroadcastType, string> = {
  general: "Live", shopping: "Live shopping", launch: "Product launch", q_and_a: "Q&A", tutorial: "Tutorial", behind_the_scenes: "Behind the scenes", competition: "Competition live",
};
export const LIVE_LIMITS = { maxProducts: 12, maxPins: 3, replayDays: 30, captionMax: 300, captionsPerMinute: 30 } as const;

export const liveDisclosuresSchema = z.object({
  paidPartnership: z.boolean().default(false),
  partnerName: z.string().trim().max(80).nullable().default(null),
  giftedProducts: z.boolean().default(false),
  affiliateLinks: z.boolean().default(false),
}).refine((d) => !d.paidPartnership || (d.partnerName?.length ?? 0) >= 2, { path: ["partnerName"], message: "Name the partner who's paying" });
export type LiveDisclosures = z.infer<typeof liveDisclosuresSchema>;
export const NO_DISCLOSURES: LiveDisclosures = { paidPartnership: false, partnerName: null, giftedProducts: false, affiliateLinks: false };

export function disclosureLines(d: LiveDisclosures | null | undefined) {
  if (!d) return [];
  const out: string[] = [];
  if (d.paidPartnership) out.push(`Paid partnership with ${d.partnerName}`);
  if (d.giftedProducts) out.push("Includes gifted products");
  if (d.affiliateLinks) out.push("Some links earn the host a commission");
  return out;
}

/** Scheduling a live event (X5): broadcast type, disclosures and replay on top of the M7 fields. */
export const liveEventV2Schema = z.object({
  title: z.string().trim().min(5).max(100),
  description: z.string().trim().max(1000).default(""),
  scheduledAt: z.string().datetime(),
  ageRestricted: z.boolean().default(false),
  productIds: z.array(z.string().uuid()).max(LIVE_LIMITS.maxProducts).default([]),
  competitionId: z.string().uuid().nullable().default(null),
  broadcastType: z.enum(LIVE_BROADCAST_TYPES).default("general"),
  disclosures: liveDisclosuresSchema.prefault({}),
  replayEnabled: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if ((v.broadcastType === "shopping" || v.broadcastType === "launch") && v.productIds.length === 0) ctx.addIssue({ code: "custom", path: ["productIds"], message: "Choose at least one product for a shopping or launch live" });
  if (v.broadcastType === "competition" && !v.competitionId) ctx.addIssue({ code: "custom", path: ["competitionId"], message: "Link the competition this live is about" });
});

export const livePinsSchema = z.object({
  productIds: z.array(z.string().uuid()).max(LIVE_LIMITS.maxPins, `Pin up to ${LIVE_LIMITS.maxPins} products at a time`).refine((a) => new Set(a).size === a.length, "Each product once"),
});
export const liveCaptionSchema = z.object({ text: z.string().trim().min(1).max(LIVE_LIMITS.captionMax) });

/** The disclosure shown under every pinned product. */
export function pinDisclosure(i: { businessName: string; priceAtPin: string | null; priceNow: string | null; available: boolean }) {
  const parts = [`Sold by ${i.businessName}.`];
  if (i.priceAtPin && i.priceNow && i.priceAtPin !== i.priceNow) parts.push(`Price when pinned: ${i.priceAtPin}; now ${i.priceNow}.`);
  else if (i.priceNow) parts.push(`Price shown: ${i.priceNow}.`);
  if (!i.available) parts.push("Currently unavailable.");
  parts.push("Check the product page for the final price and delivery before you buy.");
  return parts.join(" ");
}

export function replayAvailable(e: { status: string; endedAt: Date | null; replayEnabled: boolean }, now: Date) {
  return e.status === "ended" && e.replayEnabled && !!e.endedAt && now.getTime() - e.endedAt.getTime() <= LIVE_LIMITS.replayDays * DAY;
}

const vttTime = (ms: number) => {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3_600_000), m = Math.floor((t % 3_600_000) / 60_000), s = Math.floor((t % 60_000) / 1000), f = t % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(f).padStart(3, "0")}`;
};
const vttText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n+/g, " ");

/** WebVTT for a replay: each caption shows from its time until the next one (at most 6 seconds). */
export function captionsToVtt(lines: { text: string; at: Date }[], startedAt: Date) {
  const sorted = [...lines].sort((a, b) => a.at.getTime() - b.at.getTime());
  const cues = sorted.map((l, i) => {
    const start = l.at.getTime() - startedAt.getTime();
    const next = sorted[i + 1] ? sorted[i + 1]!.at.getTime() - startedAt.getTime() : Infinity;
    const end = Math.min(next, start + 6_000);
    return `${i + 1}\n${vttTime(start)} --> ${vttTime(Math.max(end, start + 500))}\n${vttText(l.text)}`;
  });
  return `WEBVTT\n\n${cues.join("\n\n")}${cues.length ? "\n" : ""}`;
}
