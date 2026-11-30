/**
 * Expansion X3 — discovery and creators: feed controls and reasons, curated cities, Trend Radar,
 * creator profiles, sponsorship briefs, collaborations, affiliate offers and earnings.
 */
import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "./catalog";

// ───────────── Personalised feed controls ─────────────

export const FEED_FEEDBACK_KINDS = ["hide_video", "less_business", "less_category"] as const;
export type FeedFeedbackKind = (typeof FEED_FEEDBACK_KINDS)[number];
export const feedFeedbackSchema = z.object({ kind: z.enum(FEED_FEEDBACK_KINDS), targetId: z.string().min(1).max(80) });

export interface ReasonInput {
  followed: boolean; interestMatch: boolean; engagedMatch: boolean; local: boolean; trending: boolean;
  businessName?: string | null; categoryName?: string | null; country?: string | null;
}

/**
 * Plain-language reasons for "Why am I seeing this?". Only signals the viewer gave us (follows, chosen interests,
 * what they liked or saved, their country) — never inferred sensitive traits, and never watch time alone.
 */
export function feedReasons(r: ReasonInput): string[] {
  const out: string[] = [];
  if (r.followed) out.push(`You follow ${r.businessName ?? "this business"}.`);
  if (r.interestMatch) out.push(`You chose ${r.categoryName ?? "this topic"} as an interest.`);
  else if (r.engagedMatch) out.push(`You liked or saved ${r.categoryName ?? "similar"} videos recently.`);
  if (r.local) out.push(`It's from ${r.country ?? "your country"}.`);
  if (r.trending) out.push("It's popular on VYBE right now.");
  if (!out.length) out.push("It's recent and getting good engagement. We also show new things so your feed doesn't get repetitive.");
  return out;
}

/** Spread the feed out: at most `max` items from the same source in a row of `window` items. */
export function diversify<T>(items: T[], keyOf: (t: T) => string, max = 2, window = 8): T[] {
  const out: T[] = [];
  const rest = [...items];
  while (rest.length) {
    const recent = out.slice(-window + 1).map(keyOf);
    const i = rest.findIndex((x) => recent.filter((k) => k === keyOf(x)).length < max);
    out.push(rest.splice(i === -1 ? 0 : i, 1)[0]!);
  }
  return out;
}

// ───────────── Curated cities (local discovery) ─────────────

export interface City { id: string; name: string; country: string; lat: number; lng: number }
/** A curated list; precise viewer locations are never stored — "near me" picks the nearest city in the browser. */
export const CITIES: readonly City[] = [
  { id: "ae-dubai", name: "Dubai", country: "AE", lat: 25.2048, lng: 55.2708 },
  { id: "ae-abu-dhabi", name: "Abu Dhabi", country: "AE", lat: 24.4539, lng: 54.3773 },
  { id: "ae-sharjah", name: "Sharjah", country: "AE", lat: 25.3463, lng: 55.4209 },
  { id: "us-new-york", name: "New York", country: "US", lat: 40.7128, lng: -74.006 },
  { id: "us-los-angeles", name: "Los Angeles", country: "US", lat: 34.0522, lng: -118.2437 },
  { id: "us-chicago", name: "Chicago", country: "US", lat: 41.8781, lng: -87.6298 },
  { id: "us-denver", name: "Denver", country: "US", lat: 39.7392, lng: -104.9903 },
  { id: "gb-london", name: "London", country: "GB", lat: 51.5074, lng: -0.1278 },
  { id: "gb-manchester", name: "Manchester", country: "GB", lat: 53.4808, lng: -2.2426 },
  { id: "gb-birmingham", name: "Birmingham", country: "GB", lat: 52.4862, lng: -1.8904 },
  { id: "de-berlin", name: "Berlin", country: "DE", lat: 52.52, lng: 13.405 },
  { id: "de-munich", name: "Munich", country: "DE", lat: 48.1351, lng: 11.582 },
  { id: "de-hamburg", name: "Hamburg", country: "DE", lat: 53.5511, lng: 9.9937 },
  { id: "pk-karachi", name: "Karachi", country: "PK", lat: 24.8607, lng: 67.0011 },
  { id: "pk-lahore", name: "Lahore", country: "PK", lat: 31.5204, lng: 74.3587 },
  { id: "pk-islamabad", name: "Islamabad", country: "PK", lat: 33.6844, lng: 73.0479 },
  { id: "in-mumbai", name: "Mumbai", country: "IN", lat: 19.076, lng: 72.8777 },
  { id: "in-delhi", name: "Delhi", country: "IN", lat: 28.7041, lng: 77.1025 },
  { id: "in-bengaluru", name: "Bengaluru", country: "IN", lat: 12.9716, lng: 77.5946 },
  { id: "br-sao-paulo", name: "São Paulo", country: "BR", lat: -23.5505, lng: -46.6333 },
  { id: "br-rio", name: "Rio de Janeiro", country: "BR", lat: -22.9068, lng: -43.1729 },
];
export const CITY_IDS = CITIES.map((c) => c.id) as [string, ...string[]];
export const getCity = (id: string | null | undefined) => CITIES.find((c) => c.id === id) ?? null;

/** Great-circle distance in km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export const nearestCity = (p: { lat: number; lng: number }) => [...CITIES].sort((a, b) => distanceKm(p, a) - distanceKm(p, b))[0]!;
export const citiesWithin = (city: City, km: number) => CITIES.filter((c) => distanceKm(city, c) <= km).map((c) => ({ ...c, km: Math.round(distanceKm(city, c)) }));
export const LOCAL_RADII_KM = [0, 50, 150, 500] as const;

// ───────────── Live Trend Radar ─────────────

/** Privacy & integrity thresholds. A trend is shown only if enough distinct people and sources drive it. */
export const TREND_RULES = { minUniqueViewers: 20, minSources: 2, maxShareOneSource: 0.6, minViews: 30 } as const;
export const TREND_WINDOWS = { "24h": 1, "7d": 7, "28d": 28 } as const;
export type TrendWindow = keyof typeof TREND_WINDOWS;

export interface TrendRow { tag: string; videoId: string; source: string; views: number; uniqueViewers: number; prevViews: number; interactions: number }

/**
 * Rising hashtags from per-video daily metrics. Excludes topics below the privacy threshold (too few people) and
 * topics dominated by one source (possible coordinated boosting). Every trend says why it's rising.
 */
export function computeTrends(rows: TrendRow[], limit = 20) {
  const byTag = new Map<string, TrendRow[]>();
  for (const r of rows) byTag.set(r.tag, [...(byTag.get(r.tag) ?? []), r]);
  const shown: { tag: string; views: number; prevViews: number; growth: number | null; videos: number; sources: number; interactionRate: number; signals: string[] }[] = [];
  const withheld = { privacy: 0, concentration: 0 };
  for (const [tag, rs] of byTag) {
    const views = rs.reduce((s, r) => s + r.views, 0);
    const prev = rs.reduce((s, r) => s + r.prevViews, 0);
    const viewers = rs.reduce((s, r) => s + r.uniqueViewers, 0);
    const bySource = new Map<string, number>();
    for (const r of rs) bySource.set(r.source, (bySource.get(r.source) ?? 0) + r.views);
    if (views < TREND_RULES.minViews || viewers < TREND_RULES.minUniqueViewers) { withheld.privacy++; continue; }
    const top = Math.max(...bySource.values());
    if (bySource.size < TREND_RULES.minSources || top / views > TREND_RULES.maxShareOneSource) { withheld.concentration++; continue; }
    const growth = prev > 0 ? (views - prev) / prev : null;
    const interactions = rs.reduce((s, r) => s + r.interactions, 0);
    const signals = [
      growth === null ? "New this period" : growth > 0 ? `Views up ${Math.round(growth * 100)}% on the previous period` : `Views ${Math.round(growth * 100)}% on the previous period`,
      `${bySource.size} creators or businesses posting`,
      `${(interactions / views * 100).toFixed(1)}% of views led to a like, comment, save or share`,
    ];
    shown.push({ tag, views, prevViews: prev, growth, videos: rs.length, sources: bySource.size, interactionRate: interactions / views, signals });
  }
  // Rising first: growth, then size. New topics rank by size.
  shown.sort((a, b) => (b.growth ?? 0.5) - (a.growth ?? 0.5) || b.views - a.views);
  return { trends: shown.slice(0, limit), withheld };
}

// ───────────── Creators ─────────────

export const CREATOR_AVAILABILITY = ["open", "limited", "closed"] as const;
export const creatorProfileSchema = z.object({
  headline: z.string().trim().min(10, "Describe what you make (at least 10 characters)").max(140),
  categories: z.array(z.string().min(1).max(40)).min(1, "Pick at least one category").max(5),
  city: z.string().max(40).nullable().default(null),
  availability: z.enum(CREATOR_AVAILABILITY).default("open"),
  ratesNote: z.string().trim().max(120).nullable().default(null),
  portfolioVideoIds: z.array(z.string().uuid()).max(6).default([]),
  shareAudienceMetrics: z.boolean().default(false),
  status: z.enum(["active", "paused"]).default("active"),
});

const money = z.number().int().min(0).max(100_000_000);
export const briefSchema = z.object({
  title: z.string().trim().min(5).max(100),
  description: z.string().trim().min(30, "Describe the campaign (at least 30 characters)").max(3000),
  deliverables: z.string().trim().min(10, "List what you need (e.g. 2 videos, 30–60 s)").max(1000),
  categories: z.array(z.string().min(1).max(40)).max(5).default([]),
  countries: z.array(z.string().length(2).toUpperCase()).max(20).default([]),
  currency: z.enum(SUPPORTED_CURRENCIES),
  feeMinMinor: money,
  feeMaxMinor: money,
  usageRights: z.string().trim().min(10, "Say how you'll use the content and for how long").max(500),
  applyBy: z.string().datetime({ offset: true }),
}).refine((b) => b.feeMaxMinor >= b.feeMinMinor, { message: "The maximum fee must be at least the minimum", path: ["feeMaxMinor"] });
export const applicationSchema = z.object({
  pitch: z.string().trim().min(30, "Tell the business why you're a good fit (at least 30 characters)").max(2000),
  proposedFeeMinor: money,
});
export const collabInviteSchema = z.object({
  creatorHandle: z.string().trim().min(2).max(40),
  title: z.string().trim().min(5).max(100),
  brief: z.string().trim().min(30).max(3000),
  currency: z.enum(SUPPORTED_CURRENCIES),
  feeMinor: money,
  usageRights: z.string().trim().min(10).max(500),
  dueAt: z.string().datetime({ offset: true }),
  deliverables: z.array(z.string().trim().min(5).max(300)).min(1, "Add at least one deliverable").max(10),
});
export const acceptApplicationSchema = z.object({
  feeMinor: money,
  dueAt: z.string().datetime({ offset: true }),
  deliverables: z.array(z.string().trim().min(5).max(300)).min(1).max(10),
});
export const deliverableSubmitSchema = z.object({ videoId: z.string().uuid() });
export const deliverableReviewSchema = z.object({ decision: z.enum(["approve", "changes"]), feedback: z.string().trim().max(1000).optional() })
  .refine((v) => v.decision === "approve" || (v.feedback?.length ?? 0) >= 5, { message: "Say what needs to change", path: ["feedback"] });
export const collabCancelSchema = z.object({ reason: z.string().trim().min(5).max(500) });

export const COLLAB_STATUSES = ["invited", "active", "completed", "cancelled", "declined"] as const;
export type CollabStatus = (typeof COLLAB_STATUSES)[number];
export const COLLAB_STATUS_LABELS: Record<CollabStatus, string> = {
  invited: "Waiting for the creator", active: "In progress", completed: "Completed", cancelled: "Cancelled", declined: "Declined",
};
export type CollabAction = "accept" | "decline" | "submit" | "review" | "cancel";
export const COLLAB_TRANSITIONS: Record<CollabAction, { from: readonly CollabStatus[]; by: readonly ("creator" | "business")[] }> = {
  accept: { from: ["invited"], by: ["creator"] },
  decline: { from: ["invited"], by: ["creator"] },
  submit: { from: ["active"], by: ["creator"] },
  review: { from: ["active"], by: ["business"] },
  cancel: { from: ["invited", "active"], by: ["creator", "business"] },
};
export const canCollab = (a: CollabAction, status: CollabStatus, side: "creator" | "business") =>
  COLLAB_TRANSITIONS[a].from.includes(status) && COLLAB_TRANSITIONS[a].by.includes(side);

/** Paid-partnership disclosure: a deliverable video must be marked as a paid partnership before it can be approved. */
export const DISCLOSURE_RULE = "Sponsored videos must be marked “Paid partnership” when posted. VYBE labels them for viewers.";

// ───────────── Affiliate marketplace ─────────────

export const affiliateOfferSchema = z.object({
  title: z.string().trim().min(5).max(100),
  description: z.string().trim().max(1000).default(""),
  commissionBps: z.number().int().min(1).max(5000, "Commission can be at most 50%"),
  attributionDays: z.number().int().min(1).max(90).default(30),
  holdDays: z.number().int().min(0).max(120).default(30),
  productIds: z.array(z.string().uuid()).max(50).default([]),
  autoApprove: z.boolean().default(true),
  status: z.enum(["active", "paused", "ended"]).default("active"),
  terms: z.string().trim().min(30, "Write the terms: what counts as a sale, returns and when commission is confirmed").max(3000),
});
export const affiliatePostbackSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,24}$/),
  orderRef: z.string().trim().min(1).max(80),
  event: z.enum(["purchase", "refund"]),
  amountMinor: z.number().int().min(1).max(100_000_000),
  currency: z.enum(SUPPORTED_CURRENCIES),
  /** When the click that led to the order happened (ISO). Used for the attribution window. */
  clickedAt: z.string().datetime({ offset: true }),
});
/** Commission rounds down (never over-credits). */
export const commissionFor = (amountMinor: number, bps: number) => Math.floor((amountMinor * bps) / 10_000);
export const AFFILIATE_DISCLOSURE = "Creators must tell viewers when they earn from a link or code (for example “#ad” or “affiliate link”). VYBE shows “Affiliate link” on pages reached through one.";

// ───────────── Earnings ─────────────

export const EARNING_CATEGORIES = {
  campaign_fee: { label: "Campaign fees", help: "Fees for approved collaboration work." },
  affiliate_commission: { label: "Affiliate commissions", help: "Commission on sales from your codes and links, after the returns window." },
  competition_prize: { label: "Competition prizes", help: "Cash prizes you won (paid by the sponsoring business)." },
  platform_reward: { label: "Platform rewards", help: "Rewards from VYBE programs. None are running yet." },
} as const;
export type EarningCategory = keyof typeof EARNING_CATEGORIES;
export const PAYOUT_NOTE = "Payouts aren't available yet: VYBE hasn't connected a payout provider. Amounts here are records of what businesses owe you under your agreements; arrange payment directly with the business until payouts launch. Tax documents will be provided by the payout provider.";
