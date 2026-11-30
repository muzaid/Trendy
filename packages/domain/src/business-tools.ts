/**
 * Expansion X2 — business tools: bookings (slots, time zones, state machine), CRM, loyalty, Growth Score,
 * reviews and the Business Passport. Pure rules shared by the API (which enforces them) and the clients.
 */
import { z } from "zod";

// ───────────── Time zones (no dependencies: Intl does the work) ─────────────

const dtf = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = dtf.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
    dtf.set(tz, f);
  }
  return f;
}

export function isTimeZone(tz: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

/** Wall-clock parts of an instant in a time zone. */
export function zonedParts(at: Date | number, tz: string) {
  const parts = Object.fromEntries(fmt(tz).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!);
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`, weekday,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), h: Number(parts.hour), mi: Number(parts.minute), s: Number(parts.second),
  };
}

/** Offset of `tz` from UTC at an instant, in minutes (e.g. Dubai = +240). */
export function tzOffsetMinutes(at: number, tz: string) {
  const p = zonedParts(at, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60_000);
}

/** The instant (ms) for a local date + minutes after midnight in `tz`. Handles DST by re-checking the offset. */
export function zonedToUtc(day: string, minuteOfDay: number, tz: string) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, 0, minuteOfDay);
  let t = guess - tzOffsetMinutes(guess, tz) * 60_000;
  const again = guess - tzOffsetMinutes(t, tz) * 60_000;
  if (again !== t) t = again;
  return t;
}

export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const parseHhmm = (s: string) => { const [h, m] = s.split(":").map(Number) as [number, number]; return h * 60 + m; };

/** Default time zone for a business by country (used until the business sets its own). */
export const COUNTRY_TIME_ZONES: Record<string, string> = {
  AE: "Asia/Dubai", US: "America/New_York", GB: "Europe/London", PK: "Asia/Karachi", DE: "Europe/Berlin", IN: "Asia/Kolkata", BR: "America/Sao_Paulo",
};

// ───────────── Bookings ─────────────

export interface OpeningHours { weekday: number; opensMinute: number; closesMinute: number }
export interface Slot { start: string; end: string; label: string }

/**
 * Free start times for one service, per local day.
 * A slot fits inside opening hours, isn't on a closed day, respects notice and booking window, and doesn't overlap
 * an existing booking (each booking blocks its time plus the buffer on both sides).
 */
export function computeSlots(o: {
  tz: string; fromDay: string; days: number; hours: OpeningHours[]; closures: Set<string>;
  durationMinutes: number; bufferMinutes: number; minNoticeHours: number; maxAdvanceDays: number;
  busy: { start: number; end: number }[]; now: number; stepMinutes?: number;
}) {
  const step = o.stepMinutes ?? (o.durationMinutes <= 30 ? 15 : 30);
  const earliest = o.now + o.minNoticeHours * 3_600_000;
  const latest = o.now + o.maxAdvanceDays * 86_400_000;
  const blocked = o.busy.map((b) => ({ start: b.start - o.bufferMinutes * 60_000, end: b.end + o.bufferMinutes * 60_000 }));
  const out: { day: string; slots: Slot[] }[] = [];
  for (let i = 0; i < o.days; i++) {
    const day = addDays(o.fromDay, i);
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const slots: Slot[] = [];
    if (!o.closures.has(day)) {
      for (const h of o.hours.filter((x) => x.weekday === weekday).sort((a, b) => a.opensMinute - b.opensMinute)) {
        for (let m = h.opensMinute; m + o.durationMinutes <= h.closesMinute; m += step) {
          const start = zonedToUtc(day, m, o.tz);
          const end = start + o.durationMinutes * 60_000;
          if (start < earliest || start > latest) continue;
          if (blocked.some((b) => start < b.end && end > b.start)) continue;
          slots.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString(), label: hhmm(m) });
        }
      }
    }
    out.push({ day, slots });
  }
  return out;
}

export const BOOKING_STATUSES = ["requested", "confirmed", "declined", "cancelled", "completed", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  requested: "Waiting for the business to confirm", confirmed: "Confirmed", declined: "Declined", cancelled: "Cancelled", completed: "Completed", no_show: "Missed",
};
export type BookingAction = "confirm" | "decline" | "cancel" | "reschedule" | "complete" | "no_show";
export const BOOKING_TRANSITIONS: Record<BookingAction, { from: readonly BookingStatus[]; by: readonly ("customer" | "business")[] }> = {
  confirm: { from: ["requested"], by: ["business"] },
  decline: { from: ["requested"], by: ["business"] },
  cancel: { from: ["requested", "confirmed"], by: ["customer", "business"] },
  reschedule: { from: ["requested", "confirmed"], by: ["customer", "business"] },
  complete: { from: ["confirmed"], by: ["business"] },
  no_show: { from: ["confirmed"], by: ["business"] },
};

/** Can this side take this action now? Returns a reason when it can't. */
export function bookingActionCheck(action: BookingAction, b: { status: BookingStatus; startAt: Date }, side: "customer" | "business", cancelHours: number, now = new Date()): string | null {
  const t = BOOKING_TRANSITIONS[action];
  if (!t.by.includes(side)) return "You can't do that for this booking.";
  if (!t.from.includes(b.status)) return `This booking is ${BOOKING_STATUS_LABELS[b.status].toLowerCase()}.`;
  const started = b.startAt.getTime() <= now.getTime();
  if ((action === "complete" || action === "no_show") && !started) return "You can mark this after the appointment starts.";
  if ((action === "cancel" || action === "reschedule") && started) return "This appointment has already started.";
  if (action === "reschedule" && side === "customer" && b.startAt.getTime() - now.getTime() < cancelHours * 3_600_000) {
    return `Changes are possible up to ${cancelHours} hours before. Message the business instead.`;
  }
  return null;
}

/** A customer cancellation inside the cancellation window is recorded as late (no fee is charged on VYBE). */
export const isLateCancel = (startAt: Date, cancelHours: number, now = new Date()) => startAt.getTime() - now.getTime() < cancelHours * 3_600_000;

export const bookingSettingsSchema = z.object({
  bookable: z.boolean(),
  bufferMinutes: z.number().int().min(0).max(240).default(0),
  minNoticeHours: z.number().int().min(0).max(24 * 14).default(2),
  maxAdvanceDays: z.number().int().min(1).max(365).default(60),
  cancelHours: z.number().int().min(0).max(24 * 14).default(24),
  autoConfirm: z.boolean().default(true),
});

const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use HH:MM");
export const openingHoursSchema = z.object({
  timeZone: z.string().max(64).refine(isTimeZone, "Unknown time zone"),
  hours: z.array(z.object({ weekday: z.number().int().min(0).max(6), opens: timeStr, closes: timeStr })).max(28),
  closures: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().max(80).optional() })).max(120).default([]),
}).superRefine((v, ctx) => {
  v.hours.forEach((h, i) => {
    if (parseHhmm(h.opens) >= parseHhmm(h.closes)) ctx.addIssue({ code: "custom", path: ["hours", i, "closes"], message: "Closing time must be after opening time" });
  });
  for (let d = 0; d < 7; d++) {
    const day = v.hours.map((h, i) => ({ ...h, i })).filter((h) => h.weekday === d).sort((a, b) => parseHhmm(a.opens) - parseHhmm(b.opens));
    for (let k = 1; k < day.length; k++) if (parseHhmm(day[k]!.opens) < parseHhmm(day[k - 1]!.closes)) ctx.addIssue({ code: "custom", path: ["hours", day[k]!.i, "opens"], message: "Hours overlap on the same day" });
  }
});
export const toOpeningHours = (h: { weekday: number; opens: string; closes: string }[]): OpeningHours[] =>
  h.map((x) => ({ weekday: x.weekday, opensMinute: parseHhmm(x.opens), closesMinute: parseHhmm(x.closes) }));

export const createBookingSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  startAt: z.string().datetime({ offset: true }),
  note: z.string().trim().max(500).optional(),
  /** Client-generated, so a double-tap or retry can't book twice. */
  idempotencyKey: z.string().min(8).max(80),
});
export const bookingCancelSchema = z.object({ reason: z.string().trim().min(3, "Add a short reason").max(300) });
export const bookingRescheduleSchema = z.object({ startAt: z.string().datetime({ offset: true }) });
export const bookingNoteSchema = z.object({ note: z.string().trim().max(500).optional() });

// ───────────── CRM ─────────────

export const CRM_STAGES = ["lead", "customer", "inactive"] as const;
export const CRM_STAGE_LABELS: Record<(typeof CRM_STAGES)[number], string> = { lead: "Lead", customer: "Customer", inactive: "Inactive" };
const label = z.string().trim().min(1).max(24);
export const crmContactCreateSchema = z.object({
  name: z.string().trim().min(2, "Add a name").max(120),
  email: z.string().trim().email("Enter a valid email").max(200).optional(),
  phone: z.string().trim().regex(/^[+0-9 ()-]{6,30}$/, "Use digits, spaces and + only").optional(),
  stage: z.enum(CRM_STAGES).default("lead"),
  labels: z.array(label).max(8).default([]),
  /** Required for manually added leads: the business confirms it may store this person's details. */
  consent: z.literal(true, { message: "Confirm you have permission to store this person's details" }),
});
export const crmContactUpdateSchema = z.object({ stage: z.enum(CRM_STAGES).optional(), labels: z.array(label).max(8).optional() });
export const crmNoteSchema = z.object({ body: z.string().trim().min(1, "Write a note").max(2000) });
export const crmFollowUpSchema = z.object({
  dueAt: z.string().datetime({ offset: true }),
  assignedTo: z.string().uuid(),
  note: z.string().trim().min(2, "Say what to follow up on").max(300),
});
export const crmFollowUpUpdateSchema = z.object({ status: z.enum(["done", "cancelled"]) });

// ───────────── Loyalty ─────────────

export const loyaltyTierSchema = z.object({ name: z.string().trim().min(1).max(30), minLifetimePoints: z.number().int().min(1).max(10_000_000) });
export const loyaltyProgramSchema = z.object({
  name: z.string().trim().min(2).max(60),
  status: z.enum(["active", "paused"]).default("active"),
  pointsPerVisit: z.number().int().min(0).max(10_000),
  pointsPerBooking: z.number().int().min(0).max(10_000).default(0),
  maxPointsPerIssue: z.number().int().min(1).max(100_000),
  dailyLimitPerMember: z.number().int().min(1).max(20),
  birthdayPoints: z.number().int().min(0).max(100_000).default(0),
  inactivityExpiryDays: z.number().int().min(30).max(3650).nullable().default(null),
  tiers: z.array(loyaltyTierSchema).max(5).default([]).refine((t) => new Set(t.map((x) => x.name.toLowerCase())).size === t.length, "Tier names must be unique"),
  terms: z.string().trim().min(30, "Write the program terms (at least 30 characters): how points are earned, expiry and how rewards are redeemed").max(4000),
});
export const loyaltyRewardSchema = z.object({
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  costPoints: z.number().int().min(1).max(10_000_000),
  validDays: z.number().int().min(1).max(365).default(30),
  minTier: z.string().trim().max(30).nullable().default(null),
  active: z.boolean().default(true),
});
export const loyaltyIssueSchema = z.object({
  memberCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{6,20}$/, "Enter the member code"),
  points: z.number().int().min(1).max(100_000).optional(),
  reason: z.enum(["visit", "purchase", "goodwill"]),
  note: z.string().trim().max(200).optional(),
  /** Client-generated: re-sending the same request never issues twice. */
  requestKey: z.string().min(8).max(80),
});
export const loyaltyRedeemSchema = z.object({ rewardId: z.string().uuid(), requestKey: z.string().min(8).max(80) });
export const loyaltyJoinSchema = z.object({ birthdayOptIn: z.boolean().default(false), acceptTerms: z.literal(true, { message: "Accept the program terms to join" }) });

/** Highest tier reached by lifetime earned points (tiers sorted by threshold). */
export function tierFor(lifetime: number, tiers: { name: string; minLifetimePoints: number }[]) {
  const sorted = [...tiers].sort((a, b) => a.minLifetimePoints - b.minLifetimePoints);
  let current: string | null = null;
  let next: { name: string; pointsNeeded: number } | null = null;
  for (const t of sorted) {
    if (lifetime >= t.minLifetimePoints) current = t.name;
    else { next = { name: t.name, pointsNeeded: t.minLifetimePoints - lifetime }; break; }
  }
  return { current, next };
}
export const tierRank = (name: string | null, tiers: { name: string; minLifetimePoints: number }[]) =>
  name === null ? -1 : [...tiers].sort((a, b) => a.minLifetimePoints - b.minLifetimePoints).findIndex((t) => t.name === name);

// ───────────── Business Growth Score ─────────────

export interface GrowthInputs {
  profile: { logo: boolean; cover: boolean; description: boolean; website: boolean; contactEmail: boolean; category: boolean; timeZone: boolean };
  /** Weeks (of the last 8) with at least one published video. */
  weeksWithPosts: number;
  /** Last 28 days, organic only (sponsored impressions excluded). */
  engagement: { views: number; interactions: number };
  response: { conversations: number; answeredWithin24h: number; supportCasesDue: number; supportCasesOnTime: number };
  campaigns: { prizesDue: number; prizesOnTime: number; openDisputes: number };
  trust: { activeVerificationLevels: number; openEnforcements: number };
}

export const GROWTH_FACTORS = [
  { key: "profile", label: "Profile completeness", weight: 15 },
  { key: "consistency", label: "Posting consistency", weight: 20 },
  { key: "engagement", label: "Quality engagement", weight: 20 },
  { key: "response", label: "Response reliability", weight: 20 },
  { key: "campaigns", label: "Prize & campaign delivery", weight: 15 },
  { key: "trust", label: "Trust signals", weight: 10 },
] as const;
export type GrowthFactorKey = (typeof GROWTH_FACTORS)[number]["key"];

export const GROWTH_SCORE_NOTE = "The Growth Score reflects how complete, active, responsive and trustworthy your business is on VYBE. It isn't a forecast of sales or revenue, and ads or paid promotion don't change it.";

/**
 * Explainable 0–100 score. Factors without enough data are left out and the remaining weights rescaled,
 * so new businesses aren't penalised for things that haven't happened yet. Paid promotion is never an input.
 */
export function computeGrowthScore(i: GrowthInputs) {
  type F = { key: GrowthFactorKey; label: string; weight: number; score: number | null; explanation: string; actions: string[] };
  const factor = (key: GrowthFactorKey, score: number | null, explanation: string, actions: string[]): F => {
    const def = GROWTH_FACTORS.find((f) => f.key === key)!;
    return { key, label: def.label, weight: def.weight, score: score === null ? null : Math.round(Math.max(0, Math.min(100, score))), explanation, actions };
  };
  const p = i.profile;
  const fields: [boolean, string][] = [[p.logo, "Add a logo"], [p.cover, "Add a cover image"], [p.description, "Write a description"], [p.website, "Add your website"], [p.contactEmail, "Add a contact email"], [p.category, "Choose a category"], [p.timeZone, "Set your time zone"]];
  const done = fields.filter(([ok]) => ok).length;
  const factors: F[] = [
    factor("profile", (done / fields.length) * 100, `${done} of ${fields.length} profile details filled in.`, fields.filter(([ok]) => !ok).map(([, a]) => a)),
    factor("consistency", (i.weeksWithPosts / 8) * 100, `Posted in ${i.weeksWithPosts} of the last 8 weeks.`, i.weeksWithPosts < 6 ? ["Post at least one video a week"] : []),
  ];
  if (i.engagement.views < 50) factors.push(factor("engagement", null, "Not enough views yet (50 organic views in 28 days needed).", ["Share your profile and post regularly"]));
  else {
    const rate = i.engagement.interactions / i.engagement.views;
    factors.push(factor("engagement", (rate / 0.08) * 100, `${(rate * 100).toFixed(1)}% of organic views led to a like, comment, save or share (8% or more scores full marks).`, rate < 0.04 ? ["Ask a question in your captions", "Tag products in videos"] : []));
  }
  const r = i.response;
  if (r.conversations + r.supportCasesDue === 0) factors.push(factor("response", null, "No customer messages or support cases to answer yet.", []));
  else {
    const msg = r.conversations ? r.answeredWithin24h / r.conversations : 1;
    const cases = r.supportCasesDue ? r.supportCasesOnTime / r.supportCasesDue : 1;
    factors.push(factor("response", ((msg + cases) / 2) * 100,
      `${r.answeredWithin24h} of ${r.conversations} new conversations answered within 24 hours; ${r.supportCasesOnTime} of ${r.supportCasesDue} support cases answered on time.`,
      msg < 0.8 ? ["Reply to new messages within a day", "Use saved replies for common questions"] : cases < 1 ? ["Answer support cases before their deadline"] : []));
  }
  const c = i.campaigns;
  if (c.prizesDue === 0) factors.push(factor("campaigns", null, "No prizes due yet.", []));
  else factors.push(factor("campaigns", (c.prizesOnTime / c.prizesDue) * 100 - c.openDisputes * 10,
    `${c.prizesOnTime} of ${c.prizesDue} prizes delivered on time${c.openDisputes ? `; ${c.openDisputes} open dispute${c.openDisputes > 1 ? "s" : ""}` : ""}.`,
    c.prizesOnTime < c.prizesDue ? ["Ship prizes before their delivery deadline"] : c.openDisputes ? ["Resolve open prize disputes"] : []));
  const t = i.trust;
  factors.push(factor("trust", Math.min(100, t.activeVerificationLevels * 30) - t.openEnforcements * 50,
    `${t.activeVerificationLevels} verification check${t.activeVerificationLevels === 1 ? "" : "s"} current${t.openEnforcements ? `; ${t.openEnforcements} active enforcement action${t.openEnforcements > 1 ? "s" : ""}` : ""}.`,
    t.activeVerificationLevels < 3 ? ["Complete more verification levels"] : []));
  const scored = factors.filter((f) => f.score !== null);
  const totalWeight = scored.reduce((s, f) => s + f.weight, 0);
  const score = totalWeight ? Math.round(scored.reduce((s, f) => s + f.score! * f.weight, 0) / totalWeight) : 0;
  const order = GROWTH_FACTORS.map((f) => f.key);
  factors.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return { score, factors, note: GROWTH_SCORE_NOTE };
}

// ───────────── Reviews ─────────────

export const REVIEW_BASES = ["booking", "loyalty_redemption"] as const;
export const reviewSchema = z.object({
  basisType: z.enum(REVIEW_BASES),
  basisId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().max(1000).default(""),
});
export const reviewReplySchema = z.object({ reply: z.string().trim().min(2).max(1000) });
export const REVIEW_WINDOW_DAYS = 60;

// ───────────── Business Passport ─────────────

export const PASSPORT_SECTIONS = ["verification", "reviews", "awards", "milestones", "loyalty", "catalog", "campaigns"] as const;
export type PassportSection = (typeof PASSPORT_SECTIONS)[number];
export const PASSPORT_SECTION_INFO: Record<PassportSection, { label: string; hideable: boolean; help: string }> = {
  verification: { label: "Verification", hideable: false, help: "What VYBE checked. Always shown, so customers can trust the page." },
  reviews: { label: "Customer reviews", hideable: true, help: "Ratings from people with a completed booking or a used loyalty reward." },
  awards: { label: "Competitions & winners", hideable: true, help: "Competitions you've run and their published winners." },
  milestones: { label: "Milestones", hideable: true, help: "Joined date and achievements like your first competition or 100 followers." },
  loyalty: { label: "Loyalty program", hideable: true, help: "Lets customers join your loyalty program." },
  catalog: { label: "Products & services", hideable: true, help: "Highlights from your catalog." },
  campaigns: { label: "Campaign showcase", hideable: true, help: "Your finished competitions with entry counts." },
};
export const passportSettingsSchema = z.object({
  hidden: z.array(z.enum(PASSPORT_SECTIONS)).max(PASSPORT_SECTIONS.length).refine((h) => h.every((s) => PASSPORT_SECTION_INFO[s].hideable), "Verification can't be hidden"),
});
