/**
 * Expansion X1 foundations: feature flags, locales, the support case model, verification levels and ledgers.
 * Pure rules shared by the API (which enforces them) and the clients (which explain them).
 */
import { z } from "zod";

// ───────────── Feature flags ─────────────

export const FLAG_STATES = ["off", "staff", "on", "percentage"] as const;
export type FlagState = (typeof FLAG_STATES)[number];

/** Every flag with its default. A row in feature_flags overrides the default; staff always see "staff" flags. */
export const FEATURE_FLAGS = {
  support_center: { label: "Support & Dispute Center", description: "Guided support cases with case IDs, evidence and escalation.", default: "on" },
  verification_levels: { label: "Business verification levels", description: "Contact, identity, registration and campaign/prize checks.", default: "on" },
  service_catalog: { label: "Services in the catalog", description: "Businesses can list services (duration, location) alongside products.", default: "on" },
  content_translation: { label: "Content translation", description: "\"See translation\" on captions and descriptions. Needs a translation provider in production.", default: "on" },
  interface_languages: { label: "Interface languages", description: "Arabic and Urdu interface (right-to-left). Translations are drafts pending professional review.", default: "on" },
  crm: { label: "Customer CRM", description: "Contacts, notes and follow-ups in Studio → Customers.", default: "on" },
  bookings: { label: "Appointments & booking", description: "Online booking for services, opening hours and reminders.", default: "on" },
  loyalty: { label: "Loyalty & rewards", description: "Points programs, rewards and redemption codes. Local consumer and promotions law applies.", default: "on" },
  growth_score: { label: "Business Growth Score", description: "Explainable business-health score in Studio.", default: "on" },
  business_passport: { label: "Business Passport", description: "Expanded public business page with sections the business controls.", default: "on" },
  reviews: { label: "Customer reviews", description: "Reviews from verified interactions (completed bookings, used rewards).", default: "on" },
  feed_controls: { label: "Feed controls", description: "\"Why am I seeing this\", \"Show less\" and reset for the For You feed.", default: "on" },
  trend_radar: { label: "Live Trend Radar", description: "Rising topics by country, category and time window.", default: "on" },
  local_discovery: { label: "Local discovery", description: "Businesses and offers in a chosen city (curated list).", default: "on" },
  creators: { label: "Creators & collaborations", description: "Creator profiles, sponsorship briefs and collaborations.", default: "on" },
  affiliates: { label: "Affiliate marketplace", description: "Affiliate offers, creator codes and signed merchant postbacks.", default: "on" },
  earnings: { label: "Creator Earnings Center", description: "Records of creator earnings. Payouts need a payout provider.", default: "on" },
  competition_formats: { label: "Expanded competition formats", description: "Public voting, expert panels, hybrid scoring, objective challenges, disqualification appeals.", default: "on" },
  challenge_chains: { label: "Challenge Chains", description: "Video responses linked into chains, with opt-in invitations.", default: "on" },
  achievements: { label: "Achievements & reputation", description: "Evidence-based achievements and reputation levels. Never paid.", default: "on" },
  champions: { label: "VYBE Global Champions", description: "Hall of fame of consented, delivered winners and recognized businesses.", default: "on" },
  prize_vault: { label: "Prize Vault", description: "Rewards wallet with issuer contact, rules, support links; cash prizes recorded in Earnings.", default: "on" },
  communities: { label: "Business Communities", description: "Business-run communities with rules, moderators and anti-spam limits.", default: "on" },
  smart_campaigns: { label: "Smart Campaign Builder", description: "Goal-based ad wizard with call to action, interests, schedule, labelled estimates and launch confirmation.", default: "on" },
  conversion_tracking: { label: "Conversion tracking", description: "Signed purchase postbacks for ads and the Studio conversions report.", default: "on" },
  live_shopping: { label: "Live shopping upgrades", description: "Broadcast types, disclosures, multiple pins, host captions, stream health and replays.", default: "on" },
} as const satisfies Record<string, { label: string; description: string; default: FlagState }>;
export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

export interface FlagRow { state: string; percentage: number; countries: string[] | null }

/** Stable 0–99 bucket for percentage rollouts (FNV-1a over flag + subject). */
export function rolloutBucket(flag: string, subject: string) {
  let h = 0x811c9dc5;
  for (const ch of `${flag}:${subject}`) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h % 100;
}

/** Is the flag on for this viewer? `subject` is the user id (or an anonymous device key). */
export function evaluateFlag(key: FeatureFlagKey, row: FlagRow | null | undefined, viewer: { subject: string | null; staff: boolean; country: string | null }) {
  const state = (row?.state ?? FEATURE_FLAGS[key].default) as FlagState;
  if (row?.countries?.length && (!viewer.country || !row.countries.includes(viewer.country))) return viewer.staff && state !== "off";
  switch (state) {
    case "on": return true;
    case "off": return false;
    case "staff": return viewer.staff;
    case "percentage": return viewer.staff || (!!viewer.subject && rolloutBucket(key, viewer.subject) < (row?.percentage ?? 0));
  }
}

export const flagUpdateSchema = z.object({
  state: z.enum(FLAG_STATES),
  percentage: z.number().int().min(0).max(100).default(0),
  countries: z.array(z.string().length(2).toUpperCase()).max(60).nullable().default(null),
  reason: z.string().trim().min(5, "Say why you're changing this flag").max(300),
});

// ───────────── Layout settings (admin-ordered tabs) ─────────────

/**
 * Lists of tabs whose order admins set (Admin → Layout). Items are in their code-default order;
 * a saved order is stored per list under `setting` in site_settings.
 */
export const LAYOUT_LISTS = {
  primaryNav: {
    setting: "primary_nav",
    title: "Main navigation",
    help: "The phone's bottom bar and the top menu on larger screens.",
    items: { home: "Home", discover: "Discover", competitions: "Compete", create: "Create", profile: "Profile" },
  },
  businessProfileTabs: {
    setting: "business_profile_tabs",
    title: "Business profile tabs",
    help: "The tabs on every business profile. A profile opens on the first one.",
    items: { videos: "Videos", about: "About", competitions: "Competitions", shop: "Shop", live: "Live", reviews: "Reviews" },
  },
} as const;
export type LayoutList = keyof typeof LAYOUT_LISTS;
export const LAYOUT_LIST_KEYS = Object.keys(LAYOUT_LISTS) as LayoutList[];
export type LayoutItem<L extends LayoutList> = keyof (typeof LAYOUT_LISTS)[L]["items"] & string;
export const layoutItemKeys = <L extends LayoutList>(list: L) => Object.keys(LAYOUT_LISTS[list].items) as LayoutItem<L>[];

/** A saved order made safe to render: unknown keys and repeats dropped, items added since it was saved appended in default order. */
export function normalizeOrder<L extends LayoutList>(list: L, saved: unknown): LayoutItem<L>[] {
  const keys = layoutItemKeys(list);
  const out: LayoutItem<L>[] = [];
  for (const k of Array.isArray(saved) ? saved : []) if ((keys as string[]).includes(k) && !out.includes(k)) out.push(k);
  for (const k of keys) if (!out.includes(k)) out.push(k);
  return out;
}

/** True when `order` lists every item of the list exactly once. */
export function isCompleteOrder(list: LayoutList, order: readonly string[]) {
  const keys: string[] = layoutItemKeys(list);
  return order.length === keys.length && new Set(order).size === order.length && order.every((k) => keys.includes(k));
}

export const layoutOrderUpdateSchema = z.object({
  order: z.array(z.string().max(40)).min(1).max(20),
  reason: z.string().trim().min(5, "Say why you're changing the order").max(300),
});

export const BUSINESS_PROFILE_TABS = LAYOUT_LISTS.businessProfileTabs.items;
export type BusinessProfileTab = LayoutItem<"businessProfileTabs">;
export const BUSINESS_PROFILE_TAB_KEYS = layoutItemKeys("businessProfileTabs");
export const isBusinessProfileTab = (v: unknown): v is BusinessProfileTab => typeof v === "string" && v in BUSINESS_PROFILE_TABS;
export const normalizeTabOrder = (saved: unknown) => normalizeOrder("businessProfileTabs", saved);

// ───────────── Locales ─────────────

export const LOCALES = ["en", "ar", "he", "ur"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_INFO: Record<Locale, { name: string; english: string; dir: "ltr" | "rtl"; draft: boolean }> = {
  en: { name: "English", english: "English", dir: "ltr", draft: false },
  ar: { name: "العربية", english: "Arabic", dir: "rtl", draft: true },
  he: { name: "עברית", english: "Hebrew", dir: "rtl", draft: true },
  ur: { name: "اردو", english: "Urdu", dir: "rtl", draft: true },
};
export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/** Countries whose main language has an interface translation. Everywhere else starts in English. */
const COUNTRY_LOCALE: Record<string, Locale> = {
  AE: "ar", SA: "ar", QA: "ar", KW: "ar", BH: "ar", OM: "ar", EG: "ar", JO: "ar", LB: "ar", IQ: "ar", MA: "ar", DZ: "ar", TN: "ar", LY: "ar", SD: "ar", YE: "ar", SY: "ar", PS: "ar",
  IL: "he",
  PK: "ur",
};

/** The interface language a person from this country starts with (they can change it at any time). */
export function localeForCountry(country: string | null | undefined): Locale {
  return (country && COUNTRY_LOCALE[country.toUpperCase()]) || "en";
}

/** Pick a supported locale from an Accept-Language header. */
export function negotiateLocale(header: string | null | undefined): Locale {
  if (!header) return "en";
  const tags = header.split(",").map((p) => {
    const [tag, q] = p.trim().split(";q=");
    return { tag: (tag ?? "").toLowerCase(), q: q ? Number(q) : 1 };
  }).sort((a, b) => b.q - a.q);
  for (const { tag } of tags) {
    const base = tag.split("-")[0] === "iw" ? "he" : tag.split("-")[0]; // "iw" is the legacy code for Hebrew
    if (isLocale(base)) return base;
  }
  return "en";
}

const isTimeZone = (tz: string) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };
export const regionalPrefsSchema = z.object({
  locale: z.enum(LOCALES).optional(),
  timeZone: z.string().max(64).refine(isTimeZone, "Unknown time zone").nullable().optional(),
});

export const TRANSLATABLE_SOURCES = ["video_caption", "product_description", "business_description", "comment"] as const;
export type TranslatableSource = (typeof TRANSLATABLE_SOURCES)[number];
export const translateSchema = z.object({ sourceType: z.enum(TRANSLATABLE_SOURCES), sourceId: z.string().uuid(), target: z.enum(LOCALES) });
export const translationReportSchema = z.object({
  reason: z.enum(["inaccurate", "offensive", "missing_text", "other"]),
  suggestion: z.string().trim().max(2000).optional(),
});

// ───────────── Support & Dispute Center ─────────────

export const SUPPORT_CATEGORIES = ["order", "booking", "campaign", "competition", "prize", "account", "safety", "other"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

/** What a category is about, who resolves it, and how fast we aim to respond (hours). */
export const SUPPORT_CATEGORY_INFO: Record<SupportCategory, { label: string; help: string; responsibility: "business" | "platform"; respondHours: number; links: readonly SupportLinkType[] }> = {
  order: { label: "An order or product", help: "Something you bought from a business on VYBE: wrong item, not delivered, not as described.", responsibility: "business", respondHours: 72, links: ["product"] },
  booking: { label: "A booking or service", help: "An appointment or service from a business.", responsibility: "business", respondHours: 72, links: ["product"] },
  campaign: { label: "An ad, campaign or collaboration", help: "An ad or sponsored post you think is misleading, a problem with your own campaign, or a dispute about a creator collaboration (fees, deliverables, usage rights).", responsibility: "platform", respondHours: 72, links: ["ad_campaign", "collaboration"] },
  competition: { label: "A competition", help: "Rules, eligibility, judging or results of a competition.", responsibility: "business", respondHours: 72, links: ["competition"] },
  prize: { label: "A prize or reward", help: "A prize or reward you won: claiming, delivery or the code not working.", responsibility: "business", respondHours: 48, links: ["fulfillment_case"] },
  account: { label: "My account", help: "Signing in, security, verification, account restrictions, or an achievement you think was wrongly removed.", responsibility: "platform", respondHours: 48, links: ["achievement"] },
  safety: { label: "Safety", help: "Harassment, threats, fraud or something that puts someone at risk. If someone is in immediate danger, contact local emergency services.", responsibility: "platform", respondHours: 24, links: ["video", "live_event"] },
  other: { label: "Something else", help: "Anything that doesn't fit above.", responsibility: "platform", respondHours: 72, links: ["community"] },
};

export const SUPPORT_LINK_TYPES = ["product", "ad_campaign", "competition", "fulfillment_case", "video", "live_event", "collaboration", "achievement", "community"] as const;
export type SupportLinkType = (typeof SUPPORT_LINK_TYPES)[number];

export const SUPPORT_STATUSES = ["open", "awaiting_business", "awaiting_customer", "escalated", "resolved", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const SUPPORT_STATUS_LABELS: Record<SupportStatus, string> = {
  open: "Open — waiting for VYBE", awaiting_business: "Waiting for the business", awaiting_customer: "Waiting for you",
  escalated: "Escalated to VYBE", resolved: "Resolved", closed: "Closed",
};

export type SupportSide = "customer" | "business" | "staff";
export type SupportAction = "reply" | "escalate" | "resolve" | "reopen" | "close" | "request_info";

/** Who may do what in each status. The API calls this; every allowed action has a test. */
export const SUPPORT_TRANSITIONS: Record<SupportAction, { from: readonly SupportStatus[]; by: readonly SupportSide[] }> = {
  reply: { from: ["open", "awaiting_business", "awaiting_customer", "escalated"], by: ["customer", "business", "staff"] },
  request_info: { from: ["open", "awaiting_business", "escalated"], by: ["business", "staff"] },
  // The customer can escalate a business case once the business has had its response window, or straight away for safety.
  escalate: { from: ["awaiting_business", "awaiting_customer"], by: ["customer", "business"] },
  resolve: { from: ["open", "awaiting_business", "awaiting_customer", "escalated"], by: ["business", "staff"] },
  reopen: { from: ["resolved"], by: ["customer"] },
  close: { from: ["open", "awaiting_business", "awaiting_customer", "escalated", "resolved"], by: ["customer", "staff"] },
};

export function canSupport(action: SupportAction, status: SupportStatus, side: SupportSide) {
  const t = SUPPORT_TRANSITIONS[action];
  return t.from.includes(status) && t.by.includes(side);
}

/** Status after a reply, by side: the ball moves to the other party. Staff replies on business cases leave it with the business. */
export function statusAfterReply(status: SupportStatus, side: SupportSide, responsibility: "business" | "platform"): SupportStatus {
  if (status === "escalated") return side === "customer" ? "escalated" : "awaiting_customer";
  if (side === "customer") return responsibility === "business" ? "awaiting_business" : "open";
  return "awaiting_customer";
}

/** Customers can escalate a business case when the business misses its window or after it has answered. */
export function customerCanEscalate(c: { status: SupportStatus; responsibility: string; respondBy: Date | null }, now = new Date()) {
  if (c.responsibility !== "business") return false;
  if (c.status === "awaiting_customer") return true;
  return c.status === "awaiting_business" && !!c.respondBy && c.respondBy <= now;
}

/** Case reference: VB- plus 6 characters without look-alikes (0/O, 1/I/L). */
const REF_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function supportReference(random: (n: number) => number = (n) => Math.floor(Math.random() * n)) {
  let s = "VB-";
  for (let i = 0; i < 6; i++) s += REF_ALPHABET[random(REF_ALPHABET.length)];
  return s;
}

export const openSupportCaseSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES),
  subject: z.string().trim().min(5, "Add a short summary (at least 5 characters)").max(140),
  description: z.string().trim().min(20, "Describe what happened (at least 20 characters)").max(5000),
  link: z.object({ type: z.enum(SUPPORT_LINK_TYPES), id: z.string().uuid() }).optional(),
  evidenceAssetIds: z.array(z.string().uuid()).max(5, "Attach up to 5 images").default([]),
});
export const supportReplySchema = z.object({
  body: z.string().trim().min(1, "Write a message").max(5000),
  evidenceAssetIds: z.array(z.string().uuid()).max(5).default([]),
});
export const supportActionSchema = z.object({ note: z.string().trim().max(2000).optional() });
export const supportResolveSchema = z.object({ resolution: z.string().trim().min(10, "Explain the outcome (at least 10 characters)").max(2000) });

// ───────────── Business verification levels ─────────────

export const VERIFICATION_LEVELS = ["contact", "identity", "registration", "campaign"] as const;
export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

/** Exactly what each badge means. The UI shows `verifies` and `doesNotVerify` word for word. */
export const VERIFICATION_LEVEL_INFO: Record<VerificationLevel, { label: string; verifies: string; doesNotVerify: string; validDays: number; method: "email_code" | "manual_document_review"; requires: readonly VerificationLevel[] }> = {
  contact: {
    label: "Contact verified",
    verifies: "The business can receive email at its listed contact address.",
    doesNotVerify: "Who owns the business, or that it is registered.",
    validDays: 365, method: "email_code", requires: [],
  },
  identity: {
    label: "Owner identity checked",
    verifies: "VYBE staff reviewed an identity document for the person who runs this account.",
    doesNotVerify: "That the business is registered, or the quality of its products.",
    validDays: 730, method: "manual_document_review", requires: ["contact"],
  },
  registration: {
    label: "Registered business",
    verifies: "VYBE staff reviewed registration documents matching the business's legal name and country.",
    doesNotVerify: "The quality of its products or services, or its financial standing.",
    validDays: 365, method: "manual_document_review", requires: [],
  },
  campaign: {
    label: "Cleared for campaigns & prizes",
    verifies: "VYBE staff confirmed the business can run ads and sponsor prizes: registration is current and there are no open fraud or delivery holds.",
    doesNotVerify: "That every prize will be delivered. Prize delivery is tracked separately.",
    validDays: 365, method: "manual_document_review", requires: ["registration"],
  },
};

export const VERIFICATION_REVIEW_NOTE = "Identity, registration and campaign checks are manual document reviews by VYBE staff. No automated identity or company-registry check is performed yet.";

export const verificationRequestSchema = z.discriminatedUnion("level", [
  z.object({ level: z.literal("contact") }),
  z.object({
    level: z.literal("identity"),
    fullName: z.string().trim().min(2).max(120),
    documentType: z.enum(["passport", "national_id", "driving_licence"]),
    documentAssetIds: z.array(z.string().uuid()).min(1, "Upload a photo of the document").max(3),
  }),
  z.object({
    level: z.literal("registration"),
    legalName: z.string().trim().min(2).max(160),
    registrationNumber: z.string().trim().min(2).max(60),
    registrationCountry: z.string().length(2).toUpperCase(),
    documentAssetIds: z.array(z.string().uuid()).min(1, "Upload a registration document").max(3),
  }),
  z.object({
    level: z.literal("campaign"),
    contactPhone: z.string().trim().min(6).max(30).regex(/^[+0-9 ()-]+$/, "Use digits, spaces and + only"),
    purpose: z.string().trim().min(10).max(500),
  }),
]);
export type VerificationRequest = z.infer<typeof verificationRequestSchema>;
export const verificationCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
export const verificationReviewSchema = z.object({
  decision: z.enum(["verified", "rejected"]),
  note: z.string().trim().min(5, "Explain the decision to the business").max(1000),
});
export const verificationRevokeSchema = z.object({ note: z.string().trim().min(5).max(1000) });

/** Active = verified and not past its expiry. */
export function activeLevels(rows: { level: string; status: string; expiresAt: Date | null }[], now = new Date()) {
  return new Set(rows.filter((r) => r.status === "verified" && (!r.expiresAt || r.expiresAt > now)).map((r) => r.level as VerificationLevel));
}

/** The legacy single badge ("Verified") = an active registration check. Kept in sync on businesses.verification_status. */
export const legacyVerified = (active: Set<VerificationLevel>) => active.has("registration");

// ───────────── Ledgers ─────────────

export const LEDGERS = ["loyalty_points", "creator_earnings", "affiliate_commissions"] as const;
export type LedgerName = (typeof LEDGERS)[number];
export const LEDGER_BUCKETS = ["available", "pending", "held"] as const;
