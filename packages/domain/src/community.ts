/**
 * Expansion X4 — community rules: Challenge Chains, Achievements & Reputation, Global Champions and Business Communities.
 * Everything here is pure so the API and the tests share one definition of each rule.
 */
import { z } from "zod";

// ───────────────────────────── Challenge Chains ─────────────────────────────

export const CHAIN_INVITE_SETTINGS = ["everyone", "businesses_i_follow", "nobody"] as const;
export type ChainInviteSetting = (typeof CHAIN_INVITE_SETTINGS)[number];
export const CHAIN_INVITE_LABELS: Record<ChainInviteSetting, string> = {
  everyone: "Anyone on VYBE",
  businesses_i_follow: "Only teams of businesses I follow",
  nobody: "No one",
};
/** Invitation limits: per sender per day, and one invitation per person per chain. */
export const CHAIN_LIMITS = { invitesPerDay: 5, maxDepth: 20, responsesPerUserPerChain: 3 } as const;

export const createChainSchema = z.object({
  videoId: z.string().uuid(),
  title: z.string().trim().min(4, "Give the chain a title (at least 4 characters)").max(80),
  description: z.string().trim().max(500).default(""),
  competitionId: z.string().uuid().nullable().default(null),
});
export const respondChainSchema = z.object({
  videoId: z.string().uuid(),
  /** The video you're responding to (defaults to the chain's first video). */
  parentVideoId: z.string().uuid().optional(),
});
export const chainInviteSchema = z.object({ handle: z.string().trim().min(2).max(40) });
export const chainSettingsSchema = z.object({ invites: z.enum(CHAIN_INVITE_SETTINGS) });

/** May the sender invite this person? `senderIsFollowedBusinessTeam` = the sender is on the team of a business the invitee follows. */
export function chainInviteCheck(input: { setting: ChainInviteSetting; senderIsFollowedBusinessTeam: boolean; sentToday: number; alreadyInvited: boolean; isSelf: boolean; alreadyResponded: boolean }):
  { ok: true } | { ok: false; message: string } {
  if (input.isSelf) return { ok: false, message: "You can't invite yourself." };
  if (input.setting === "nobody") return { ok: false, message: "This person doesn't accept chain invitations." };
  if (input.setting === "businesses_i_follow" && !input.senderIsFollowedBusinessTeam) return { ok: false, message: "This person only accepts invitations from businesses they follow." };
  if (input.alreadyInvited) return { ok: false, message: "You've already invited this person to this chain." };
  if (input.alreadyResponded) return { ok: false, message: "This person has already joined the chain." };
  if (input.sentToday >= CHAIN_LIMITS.invitesPerDay) return { ok: false, message: `You can send ${CHAIN_LIMITS.invitesPerDay} chain invitations a day.` };
  return { ok: true };
}

/**
 * Whether a response counts toward a linked competition's prizes. It only counts when the chain is linked to a
 * competition AND the response was entered (and accepted) under that competition's rules — joining a chain alone never does.
 */
export function chainPrizeNote(linked: { title: string; status: string } | null): string {
  if (!linked) return "This chain isn't linked to a competition. Responses don't count toward any prize.";
  if (!["active"].includes(linked.status)) return `Linked to “${linked.title}”, which isn't taking entries. Responses don't count toward its prizes.`;
  return `Linked to “${linked.title}”. A response only counts toward prizes if you also enter it in the competition and it's accepted under the official rules.`;
}

// ───────────────────────────── Achievements & Reputation ─────────────────────────────

export type AchievementSubject = "user" | "business";

export interface AchievementDef {
  subject: AchievementSubject;
  label: string;
  /** Plain-language criterion shown on profiles. */
  criterion: string;
  points: number;
  /** Earned achievements expire after this many days unless re-earned (null = no expiry). */
  expiresDays: number | null;
}

/**
 * Code-defined achievements. Every one is earned from recorded activity on VYBE; none can be bought,
 * and paid features (ads, plans) never count toward them.
 */
export const ACHIEVEMENTS = {
  first_entry: { subject: "user", label: "First entry", criterion: "Had an entry accepted into a competition.", points: 10, expiresDays: null },
  prize_winner: { subject: "user", label: "Prize winner", criterion: "Won a competition prize that was delivered.", points: 40, expiresDays: null },
  chain_starter: { subject: "user", label: "Chain starter", criterion: "Started a challenge chain that 3 or more other people joined.", points: 20, expiresDays: null },
  trusted_reviewer: { subject: "user", label: "Trusted reviewer", criterion: "Published 3 reviews from verified bookings or rewards.", points: 20, expiresDays: null },
  creator_partner: { subject: "user", label: "Creator partner", criterion: "Completed a paid collaboration with a business.", points: 25, expiresDays: null },
  community_helper: { subject: "user", label: "Community helper", criterion: "Wrote 10 replies in business communities in the last year that weren't removed.", points: 15, expiresDays: 365 },
  verified_business: { subject: "business", label: "Verified business", criterion: "Passed VYBE's business registration check.", points: 30, expiresDays: null },
  reliable_sponsor: { subject: "business", label: "Reliable sponsor", criterion: "Delivered 3 or more competition prizes in the last year with none overdue.", points: 40, expiresDays: 365 },
  community_host: { subject: "business", label: "Community host", criterion: "Runs a community with 10 or more members.", points: 15, expiresDays: null },
} as const satisfies Record<string, AchievementDef>;
export type AchievementCode = keyof typeof ACHIEVEMENTS;
export const ACHIEVEMENT_CODES = Object.keys(ACHIEVEMENTS) as AchievementCode[];

export interface UserAchievementFacts {
  acceptedEntries: number;
  deliveredPrizes: number;
  chainsWith3Responders: number;
  publishedReviews: number;
  completedCollaborations: number;
  communityRepliesLastYear: number;
}
export interface BusinessAchievementFacts {
  registrationVerified: boolean;
  deliveredPrizesLastYear: number;
  overduePrizesLastYear: number;
  largestCommunityMembers: number;
}

/** Which achievements the facts support, with the evidence recorded alongside each award. */
export function earnedAchievements(subject: "user", f: UserAchievementFacts): { code: AchievementCode; evidence: Record<string, number | boolean> }[];
export function earnedAchievements(subject: "business", f: BusinessAchievementFacts): { code: AchievementCode; evidence: Record<string, number | boolean> }[];
export function earnedAchievements(subject: AchievementSubject, f: UserAchievementFacts | BusinessAchievementFacts) {
  const out: { code: AchievementCode; evidence: Record<string, number | boolean> }[] = [];
  if (subject === "user") {
    const u = f as UserAchievementFacts;
    if (u.acceptedEntries >= 1) out.push({ code: "first_entry", evidence: { acceptedEntries: u.acceptedEntries } });
    if (u.deliveredPrizes >= 1) out.push({ code: "prize_winner", evidence: { deliveredPrizes: u.deliveredPrizes } });
    if (u.chainsWith3Responders >= 1) out.push({ code: "chain_starter", evidence: { chains: u.chainsWith3Responders } });
    if (u.publishedReviews >= 3) out.push({ code: "trusted_reviewer", evidence: { publishedReviews: u.publishedReviews } });
    if (u.completedCollaborations >= 1) out.push({ code: "creator_partner", evidence: { completedCollaborations: u.completedCollaborations } });
    if (u.communityRepliesLastYear >= 10) out.push({ code: "community_helper", evidence: { replies: u.communityRepliesLastYear } });
  } else {
    const b = f as BusinessAchievementFacts;
    if (b.registrationVerified) out.push({ code: "verified_business", evidence: { registrationVerified: true } });
    if (b.deliveredPrizesLastYear >= 3 && b.overduePrizesLastYear === 0) out.push({ code: "reliable_sponsor", evidence: { delivered: b.deliveredPrizesLastYear, overdue: 0 } });
    if (b.largestCommunityMembers >= 10) out.push({ code: "community_host", evidence: { members: b.largestCommunityMembers } });
  }
  return out;
}

export const REPUTATION_LEVELS = [
  { min: 0, label: "New" },
  { min: 20, label: "Active" },
  { min: 50, label: "Established" },
  { min: 90, label: "Trusted" },
] as const;

/** Reputation = the points of active (unexpired, unrevoked) achievements. No other input. */
export function reputation(active: AchievementCode[]): { points: number; level: string; next: { label: string; at: number } | null } {
  const points = active.reduce((s, c) => s + ACHIEVEMENTS[c].points, 0);
  let idx = 0;
  REPUTATION_LEVELS.forEach((l, i) => { if (points >= l.min) idx = i; });
  const next = REPUTATION_LEVELS[idx + 1];
  return { points, level: REPUTATION_LEVELS[idx]!.label, next: next ? { label: next.label, at: next.min } : null };
}

export const revokeAchievementSchema = z.object({ reason: z.string().trim().min(10, "Explain why (the holder sees this)").max(500) });

// ───────────────────────────── Global Champions ─────────────────────────────

/** Champion titles from delivered, consented wins. */
export function championTitle(wins: number): string {
  if (wins >= 5) return "Five-time champion";
  if (wins >= 3) return "Three-time champion";
  if (wins >= 2) return "Two-time champion";
  return "Champion";
}

export const championsQuerySchema = z.object({
  year: z.coerce.number().int().min(2024).max(2100).optional(),
  country: z.string().length(2).toUpperCase().optional(),
  category: z.string().max(40).optional(),
});

// ───────────────────────────── Business Communities ─────────────────────────────

export const COMMUNITY_ROLES = ["member", "moderator"] as const;
export type CommunityRole = (typeof COMMUNITY_ROLES)[number];

/** Anti-spam limits, enforced on the server and shown in the composer. */
export const COMMUNITY_LIMITS = { postsPer10Min: 3, repliesPerHour: 20, maxLinks: 2, linkFreeHours: 24, maxBody: 2000 } as const;

export const communitySchema = z.object({
  name: z.string().trim().min(3, "Name is too short").max(60),
  description: z.string().trim().min(20, "Describe the community (at least 20 characters)").max(500),
  rules: z.string().trim().min(20, "Write the community rules (at least 20 characters)").max(3000),
});
export const communityPatchSchema = communitySchema.partial().extend({ status: z.enum(["active", "archived"]).optional() });
export const joinCommunitySchema = z.object({ acceptRules: z.literal(true, { message: "Accept the community rules to join" }) });
export const communityPostSchema = z.object({
  body: z.string().trim().min(2, "Write something").max(COMMUNITY_LIMITS.maxBody),
  parentId: z.string().uuid().optional(),
});
export const moderatePostSchema = z.object({ action: z.enum(["hide", "remove", "restore"]), reason: z.string().trim().min(5, "Give a reason (the author sees it)").max(300) });
export const memberActionSchema = z.object({
  action: z.enum(["make_moderator", "make_member", "mute", "unmute", "ban"]),
  hours: z.number().int().min(1).max(24 * 30).optional(),
  reason: z.string().trim().max(300).default(""),
});

const LINK_RE = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(com|net|org|io|co|shop|store|me|ly)\b/gi;
export function countLinks(body: string) { return (body.match(LINK_RE) ?? []).length; }

/** Server-side anti-spam check for a new post or reply. Moderators skip the rate limits but not the link cap. */
export function postCheck(input: { body: string; isReply: boolean; recentPosts10m: number; recentReplies1h: number; memberForHours: number; isModerator: boolean; muted: boolean }):
  { ok: true } | { ok: false; code: string; message: string } {
  if (input.muted) return { ok: false, code: "community.muted", message: "A moderator has muted you in this community for now." };
  const links = countLinks(input.body);
  if (links > COMMUNITY_LIMITS.maxLinks) return { ok: false, code: "community.links", message: `Posts can contain up to ${COMMUNITY_LIMITS.maxLinks} links.` };
  if (!input.isModerator) {
    if (links > 0 && input.memberForHours < COMMUNITY_LIMITS.linkFreeHours) return { ok: false, code: "community.new_links", message: `New members can post links after ${COMMUNITY_LIMITS.linkFreeHours} hours.` };
    if (!input.isReply && input.recentPosts10m >= COMMUNITY_LIMITS.postsPer10Min) return { ok: false, code: "community.rate", message: `You can start ${COMMUNITY_LIMITS.postsPer10Min} posts every 10 minutes.` };
    if (input.isReply && input.recentReplies1h >= COMMUNITY_LIMITS.repliesPerHour) return { ok: false, code: "community.rate", message: `You can reply ${COMMUNITY_LIMITS.repliesPerHour} times an hour.` };
  }
  return { ok: true };
}
