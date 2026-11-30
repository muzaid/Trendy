/**
 * Milestone 6 — notifications, preferences, broadcasts and inbox rules.
 * Pure functions: the API enforces them, the UI explains them.
 */
import { z } from "zod";
import { ageOn } from "./age";
import { COUNTRY_CODES } from "./countries";
import { passwordField } from "./schemas";

// ───────────────────────────── Notification categories ─────────────────────────────

export const NOTIFICATION_CATEGORIES = ["security", "rewards", "messages", "competitions", "business", "social", "announcements"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const CHANNELS = ["in_app", "email"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CATEGORY_INFO: Record<NotificationCategory, { label: string; description: string; locked: Channel[]; marketing: boolean }> = {
  security: { label: "Account & security", description: "New sign-ins, password changes, account restrictions.", locked: ["in_app", "email"], marketing: false },
  rewards: { label: "Prizes & rewards", description: "Wins, claim deadlines, delivery updates, and loyalty points and rewards.", locked: ["in_app"], marketing: false },
  messages: { label: "Messages & bookings", description: "Replies from businesses in your inbox, and booking confirmations and reminders.", locked: [], marketing: false },
  competitions: { label: "Competitions", description: "Entry status, results and deadlines for competitions you entered.", locked: [], marketing: false },
  business: { label: "Business workspace", description: "For business teams: new prizes to ship, disputes, inbox requests, invitations.", locked: [], marketing: false },
  social: { label: "Comments & replies", description: "Replies to your comments and comments on your business's videos.", locked: [], marketing: false },
  announcements: { label: "Business updates", description: "Announcements from businesses you subscribed to.", locked: [], marketing: true },
};

/** Map a notification type (e.g. "prize.shipped", "fulfillment.overdue") to its category. */
export function categoryOf(type: string): NotificationCategory {
  const p = type.split(".")[0];
  if (p === "security") return "security";
  if (p === "prize" || p === "loyalty") return "rewards";
  if (p === "message" || p === "booking") return "messages";
  if (p === "competition" || p === "entry") return "competitions";
  if (p === "social") return "social";
  if (p === "broadcast" || p === "live") return "announcements";
  return "business"; // fulfillment.*, business.*, ops.*, inbox.*, team.*
}

export type ChannelPrefs = Record<NotificationCategory, Record<Channel, boolean>>;

export const DEFAULT_CHANNEL_PREFS: ChannelPrefs = {
  security: { in_app: true, email: true },
  rewards: { in_app: true, email: true },
  messages: { in_app: true, email: true },
  competitions: { in_app: true, email: false },
  business: { in_app: true, email: true },
  social: { in_app: true, email: false },
  announcements: { in_app: true, email: false },
};

export interface Preferences {
  channels: ChannelPrefs;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
  /** User-chosen cap on business announcements across all businesses per rolling 7 days. */
  maxAnnouncementsPerWeek: number;
}

export const DEFAULT_PREFERENCES: Preferences = {
  channels: DEFAULT_CHANNEL_PREFS,
  quietHours: { enabled: true, start: "22:00", end: "08:00", timezone: "UTC" },
  maxAnnouncementsPerWeek: 5,
};

/** Merge stored (possibly partial/old) preferences over defaults, then force locked channels on. */
export function resolvePreferences(stored: Partial<Preferences> | null | undefined): Preferences {
  const channels = {} as ChannelPrefs;
  for (const c of NOTIFICATION_CATEGORIES) {
    channels[c] = { ...DEFAULT_CHANNEL_PREFS[c], ...(stored?.channels?.[c] ?? {}) };
    for (const locked of CATEGORY_INFO[c].locked) channels[c][locked] = true;
  }
  return {
    channels,
    quietHours: { ...DEFAULT_PREFERENCES.quietHours, ...(stored?.quietHours ?? {}) },
    maxAnnouncementsPerWeek: stored?.maxAnnouncementsPerWeek ?? DEFAULT_PREFERENCES.maxAnnouncementsPerWeek,
  };
}

export function channelEnabled(p: Preferences, category: NotificationCategory, channel: Channel) {
  if (CATEGORY_INFO[category].locked.includes(channel)) return true;
  return p.channels[category][channel];
}

// ───────────────────────────── Quiet hours ─────────────────────────────

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const toMin = (s: string) => { const m = HHMM.exec(s)!; return Number(m[1]) * 60 + Number(m[2]); };

export function isValidTimeZone(tz: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

/** Minutes past local midnight in `tz`. */
function localMinutes(now: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/**
 * If `now` falls inside the quiet window, returns when it ends (the earliest time an interruptive
 * channel such as email may be sent); otherwise null. Windows may wrap midnight (22:00–08:00).
 * In-app notifications are never delayed — they're silent until opened.
 */
export function quietHoursEnd(now: Date, q: Preferences["quietHours"]): Date | null {
  if (!q.enabled || !HHMM.test(q.start) || !HHMM.test(q.end) || q.start === q.end) return null;
  const tz = isValidTimeZone(q.timezone) ? q.timezone : "UTC";
  const cur = localMinutes(now, tz);
  const s = toMin(q.start), e = toMin(q.end);
  const inside = s < e ? cur >= s && cur < e : cur >= s || cur < e;
  if (!inside) return null;
  const minsLeft = (e - cur + 1440) % 1440;
  const at = new Date(now.getTime() + minsLeft * 60_000);
  at.setUTCSeconds(0, 0);
  return at;
}

/** Security notices are sent immediately regardless of quiet hours. */
export function respectsQuietHours(category: NotificationCategory) {
  return category !== "security";
}

// ───────────────────────────── Broadcasts ─────────────────────────────

export const BROADCAST_TYPES = ["new_product", "new_video", "live_starting", "competition_launch", "reward_update", "sale", "service"] as const;
export type BroadcastType = (typeof BROADCAST_TYPES)[number];
export const BROADCAST_TYPE_LABEL: Record<BroadcastType, string> = {
  new_product: "New product", new_video: "New video", live_starting: "Live starting", competition_launch: "Competition launch",
  reward_update: "Reward update", sale: "Sale", service: "Service announcement",
};
/** Types that may go to a service relationship (competition participants) without marketing consent. */
export const SERVICE_TYPES: BroadcastType[] = ["reward_update", "service"];

/** Platform-wide safeguards. Shown in the composer before sending. */
export const BROADCAST_LIMITS = {
  perBusinessPerDay: 1,
  perBusinessPerWeek: 3,
  /** A user receives at most this many broadcasts from one business per rolling 7 days. */
  perRecipientPerBusinessPerWeek: 2,
  /** Unverified businesses can reach at most this many recipients per broadcast. */
  unverifiedRecipientCap: 1000,
  minMarketingAge: 18,
} as const;

export type SuppressionReason =
  | "not_subscribed" | "unsubscribed" | "blocked_business" | "under_age" | "country_disabled" | "account_inactive"
  | "business_cap" | "user_weekly_cap" | "not_participant" | "team_member" | "recipient_cap";

export const SUPPRESSION_LABEL: Record<SuppressionReason, string> = {
  not_subscribed: "Follows you but hasn't opted in to updates",
  unsubscribed: "Unsubscribed (suppression list)",
  blocked_business: "Blocked your business (suppression list)",
  under_age: "Under 18 — marketing not permitted",
  country_disabled: "Broadcasts unavailable in their country",
  account_inactive: "Account restricted",
  business_cap: "Already got 2 of your broadcasts this week",
  user_weekly_cap: "Reached their own weekly limit",
  not_participant: "Not a participant in that competition",
  team_member: "Member of your team",
  recipient_cap: "Above the recipient cap for unverified businesses",
};

export interface RecipientFacts {
  subscription: "subscribed" | "unsubscribed" | null;
  blockedBusiness: boolean;
  birthDate: Date;
  countryBroadcastsEnabled: boolean;
  active: boolean;
  isParticipant: boolean;
  isTeamMember: boolean;
  fromThisBusinessLast7d: number;
  announcementsLast7d: number;
  userWeeklyMax: number;
}

/** Decide whether one person may receive a broadcast. Returns the first suppression reason, or null. */
export function broadcastEligibility(basis: "marketing_opt_in" | "service_relationship", r: RecipientFacts, now: Date): SuppressionReason | null {
  if (r.isTeamMember) return "team_member";
  if (!r.active) return "account_inactive";
  if (r.blockedBusiness) return "blocked_business";
  if (r.subscription === "unsubscribed") return "unsubscribed";
  if (basis === "marketing_opt_in") {
    if (r.subscription !== "subscribed") return "not_subscribed";
    if (ageOn(r.birthDate, now) < BROADCAST_LIMITS.minMarketingAge) return "under_age";
  } else if (!r.isParticipant) return "not_participant";
  if (!r.countryBroadcastsEnabled) return "country_disabled";
  if (r.fromThisBusinessLast7d >= BROADCAST_LIMITS.perRecipientPerBusinessPerWeek) return "business_cap";
  if (r.announcementsLast7d >= r.userWeeklyMax) return "user_weekly_cap";
  return null;
}

/** Business-level send limits. */
export function businessSendCheck(sentLast24h: number, sentLast7d: number): { ok: true } | { ok: false; reason: string } {
  if (sentLast24h >= BROADCAST_LIMITS.perBusinessPerDay) return { ok: false, reason: `You can send ${BROADCAST_LIMITS.perBusinessPerDay} broadcast per 24 hours.` };
  if (sentLast7d >= BROADCAST_LIMITS.perBusinessPerWeek) return { ok: false, reason: `You can send ${BROADCAST_LIMITS.perBusinessPerWeek} broadcasts per 7 days.` };
  return { ok: true };
}

const internalLink = z.string().trim().max(300).refine((v) => /^\/[a-z0-9/_\-?=&%.]*$/i.test(v) && !v.startsWith("//"), "Use a link to a VYBE page (it must start with /)");

export const broadcastSchema = z.object({
  type: z.enum(BROADCAST_TYPES),
  title: z.string().trim().min(3, "Add a short headline").max(80),
  body: z.string().trim().min(10, "Say a little more").max(500),
  link: internalLink.optional().or(z.literal("").transform(() => undefined)),
  audience: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("subscribers"), countries: z.array(z.enum(COUNTRY_CODES)).max(20).default([]), languages: z.array(z.string().min(2).max(8)).max(10).default([]) }),
    z.object({ kind: z.literal("competition_participants"), competitionId: z.string().uuid() }),
  ]),
  scheduledAt: z.string().datetime().optional(),
}).superRefine((v, ctx) => {
  if (v.audience.kind === "competition_participants" && !SERVICE_TYPES.includes(v.type)) {
    ctx.addIssue({ code: "custom", path: ["type"], message: "Competition participants can only receive reward updates or service announcements (they haven't opted in to marketing)." });
  }
});
export type BroadcastInput = z.input<typeof broadcastSchema>;
export type BroadcastData = z.infer<typeof broadcastSchema>;

// ───────────────────────────── Inbox ─────────────────────────────

export const INBOX_LIMITS = {
  /** A consumer can send this many messages in a row before the business replies (spam control). */
  maxUnansweredUserMessages: 5,
  /** New conversations a consumer may start per 24 hours. */
  newConversationsPerDay: 10,
} as const;

export const messageSchema = z.object({ body: z.string().trim().min(1, "Write a message").max(2000) });
export const startConversationSchema = z.object({ body: z.string().trim().min(1, "Write a message").max(2000), subject: z.string().trim().max(120).optional() });
export const conversationUpdateSchema = z.object({
  status: z.enum(["open", "closed"]).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  labels: z.array(z.string().trim().min(1).max(24)).max(8).optional(),
});
export const savedReplySchema = z.object({ title: z.string().trim().min(2).max(60), body: z.string().trim().min(2).max(2000) });

/** Median first-response time in minutes for answered conversations, or null with too few samples. */
export function medianFirstResponseMinutes(samples: number[]) {
  if (samples.length < 3) return null;
  const s = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
}

// ───────────────────────────── Preferences & account schemas ─────────────────────────────

export const preferencesSchema = z.object({
  channels: z.partialRecord(z.enum(NOTIFICATION_CATEGORIES), z.object({ in_app: z.boolean(), email: z.boolean() }).partial()).optional(),
  quietHours: z.object({
    enabled: z.boolean(),
    start: z.string().regex(HHMM, "Use HH:MM"),
    end: z.string().regex(HHMM, "Use HH:MM"),
    timezone: z.string().max(64).refine(isValidTimeZone, "Unknown time zone"),
  }).optional(),
  maxAnnouncementsPerWeek: z.number().int().min(0).max(21).optional(),
  marketingEmail: z.boolean().optional(),
});

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password: passwordField });
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordField });

export const TOKEN_TTL = { verify_email: 48 * 3_600_000, reset_password: 30 * 60_000 } as const;
