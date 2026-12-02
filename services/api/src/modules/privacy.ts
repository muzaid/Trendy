/**
 * Expansion X6: "Download my data" and "Delete my account".
 *
 * Every column that points at a user is listed in USER_DATA_MAP with two decisions: whether it's part of the
 * person's export, and what happens to it when they delete their account. A test fails if a table gains a user
 * column that isn't listed, so later features can't forget either.
 *
 * Deletion anonymizes the user row rather than removing it: records other people rely on (prize fulfilment,
 * bookings with businesses, support cases, enforcement, audit logs, ledgers, competition results) stay intact but
 * no longer identify the person. Personal content and activity are deleted or hidden.
 */
import {
  bookings, businesses, comments, fulfillmentCases, liveMessages, userProfiles, users, videos, affiliateLinks, businessMembers, crmContacts, type Db,
} from "@vybe/db";
import { verifyPassword } from "@vybe/db/password";
import * as schema from "@vybe/db";
import { and, eq, gt, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit } from "../lib/audit";
import { invalid, conflict } from "../lib/errors";
import { requireStepUp } from "../lib/guards";
import { SESSION_COOKIE } from "../lib/session";
import type { ModulePlugin } from "./types";

type Erase =
  | "delete" // rows are deleted
  | "keep" // kept, linked to the anonymized account (reason in `why`)
  | "custom"; // handled explicitly in eraseAccount
interface Rule { export: boolean; erase: Erase; why: string }

const KEEP_STAFF: Rule = { export: false, erase: "keep", why: "Who did something on the platform or for a business (accountability record)" };
const rule = (exp: boolean, erase: Erase, why: string): Rule => ({ export: exp, erase, why });

/** table.column → decisions. Keep in sync with the schema; the privacy test enforces completeness. */
export const USER_DATA_MAP: Record<string, Rule> = {
  "users.id": rule(true, "custom", "Anonymized: email, birth date, password and time zone removed; status deleted"),
  "user_profiles.user_id": rule(true, "custom", "Anonymized: handle, name, avatar, bio and interests removed"),
  "sessions.user_id": rule(true, "delete", "Signed out everywhere"),
  "email_tokens.user_id": rule(false, "delete", "Single-use tokens (hashed)"),
  "mfa_challenges.user_id": rule(false, "delete", "Sign-in challenges"),
  "user_mfa.user_id": rule(false, "delete", "Authenticator secret"),
  "notifications.user_id": rule(true, "delete", "Personal inbox"),
  "notification_deliveries.user_id": rule(false, "delete", "Delivery attempts"),
  "notification_preferences.user_id": rule(true, "delete", "Settings"),
  "push_subscriptions.user_id": rule(false, "delete", "Device push addresses (notifications stop)"),
  "share_events.user_id": rule(true, "delete", "Which platforms you shared videos to"),
  "consents.user_id": rule(true, "keep", "Proof of consent for messages already sent; nothing new is sent to deleted accounts"),
  "video_likes.user_id": rule(true, "delete", "Activity"),
  "video_saves.user_id": rule(true, "delete", "Activity"),
  "business_follows.user_id": rule(true, "delete", "Activity"),
  "business_subscriptions.user_id": rule(true, "delete", "Activity"),
  "feed_feedback.user_id": rule(true, "delete", "Feed preferences"),
  "comments.user_id": rule(true, "custom", "Marked deleted and the text removed; replies stay"),
  "videos.owner_user_id": rule(true, "custom", "Personal videos are deleted; videos posted for a business stay with the business"),
  "media_assets.owner_user_id": rule(false, "keep", "Files are removed with their video; business media stays with the business"),
  "live_messages.user_id": rule(true, "custom", "Chat messages removed"),
  "live_timeouts.user_id": rule(false, "delete", "Chat timeouts"),
  "community_members.user_id": rule(true, "delete", "Memberships"),
  "community_posts.author_user_id": rule(true, "delete", "Posts"),
  "reviews.user_id": rule(true, "delete", "Reviews"),
  "chain_invitations.from_user_id": rule(true, "delete", "Invitations"),
  "chain_invitations.to_user_id": rule(true, "delete", "Invitations"),
  "chain_links.user_id": rule(true, "delete", "Chain responses"),
  "challenge_chains.creator_user_id": rule(true, "keep", "Other people's responses belong to the chain; it shows as from a deleted account"),
  "creator_profiles.user_id": rule(true, "delete", "Creator profile"),
  "creator_applications.creator_id": rule(true, "delete", "Applications to briefs"),
  "collaborations.creator_id": rule(true, "keep", "Agreement and earnings record with a business"),
  "affiliate_links.creator_id": rule(true, "custom", "Codes stop working (removed); commission records stay"),
  "winner_publications.user_id": rule(true, "delete", "Public winner listing withdrawn"),
  "competition_entries.user_id": rule(true, "keep", "Results must stay consistent; the entry's personal video is deleted"),
  "competition_votes.voter_user_id": rule(true, "keep", "Vote totals are part of published results"),
  "competition_awards.user_id": rule(true, "keep", "Prize record (legal and tax)"),
  "fulfillment_cases.winner_user_id": rule(true, "keep", "Prize delivery record (legal and tax)"),
  "bookings.customer_id": rule(true, "custom", "Upcoming bookings are cancelled; past ones stay in the business's records"),
  "loyalty_members.user_id": rule(true, "keep", "Points ledger and redemptions are business records; the membership no longer identifies anyone"),
  "conversations.user_id": rule(true, "keep", "The business's correspondence record"),
  "support_cases.opened_by": rule(true, "keep", "Disputes and their outcome"),
  "appeals.appellant_user_id": rule(true, "keep", "Enforcement record"),
  "enforcement_actions.subject_user_id": rule(true, "keep", "Enforcement record (repeat-abuse checks)"),
  "moderation_cases.reporter_id": rule(true, "keep", "Reports stay with the moderation case"),
  "translation_reports.user_id": rule(true, "keep", "Quality reports"),
  "business_members.user_id": rule(true, "custom", "Team memberships end (removed)"),
  "business_blocks.user_id": rule(false, "keep", "A business's own moderation record"),
  "crm_contacts.user_id": rule(false, "custom", "Unlinked from the account; the business's own record is the business's to keep or erase"),
  "businesses.owner_user_id": rule(false, "keep", "Blocked: an active business needs a new owner or to be closed first"),
  "competition_judges.user_id": rule(false, "keep", "Judging record for published results"),
  "competition_scores.judge_user_id": rule(false, "keep", "Judging record for published results"),
  // People acting for a business or for VYBE.
  ...Object.fromEntries([
    "achievement_awards.revoked_by", "ad_campaigns.created_by", "ad_campaigns.reviewed_by", "appeals.decided_by", "assurance_evidence.uploaded_by",
    "audit_logs.actor_id", "broadcasts.created_by", "business_members.invited_by", "business_postback_keys.created_by", "business_verifications.requested_by",
    "business_verifications.reviewed_by", "collaborations.created_by", "communities.created_by", "community_posts.moderated_by",
    "competition_disqualifications.by_user_id", "competition_disqualifications.decided_by", "competition_entries.reviewed_by", "competition_entries.verified_by",
    "competition_judges.invited_by", "competition_results.finalized_by", "competition_rule_versions.created_by", "competition_votes.voided_by",
    "competitions.reviewed_by", "competitions.submitted_by", "competitions.finalized_by", "competitions.votes_reviewed_by", "conversations.assigned_to",
    "crm_contacts.created_by", "crm_follow_ups.assigned_to", "crm_follow_ups.created_by", "crm_notes.author_id", "enforcement_actions.decided_by",
    "enforcement_actions.reversed_by", "feature_flags.updated_by", "fulfillment_cases.resolved_by", "fulfillment_events.actor_id", "ledger_entries.created_by",
    "live_captions.author_id", "live_events.created_by", "live_events.stopped_by", "live_pin_events.pinned_by", "loyalty_redemptions.used_by",
    "messages.sender_user_id", "moderation_cases.reviewer_id", "prize_reservations.verified_by", "saved_replies.created_by", "site_settings.updated_by", "sponsorship_briefs.created_by",
    "stories.created_by", "support_case_events.actor_user_id", "support_cases.assigned_to",
  ].map((k) => [k, KEEP_STAFF])),
};

/** Tables keyed by viewer (no foreign key): `u:<id>` or the bare id. Short-lived counting data, deleted. */
export const VIEWER_KEY_TABLES = ["view_dedupe", "video_view_dedupe", "story_views", "live_presence", "live_product_taps", "ad_impressions", "ad_clicks"];

/** Columns never included in an export (secrets, hashes, encrypted data, internal keys). */
const REDACT = /(hash|secret|ciphertext|token|idempotency|dedupe|^ip)/i;
const EXPORT_ROW_LIMIT = 5000;

const tables = new Map<string, PgTable>();
for (const v of Object.values(schema)) if (v instanceof PgTable) tables.set(getTableConfig(v).name, v);

/** Every (table.column) with a foreign key to users. Used by the completeness test. */
export function userColumns() {
  const out: string[] = [];
  for (const [name, t] of tables) {
    for (const fk of getTableConfig(t).foreignKeys) {
      const r = fk.reference();
      if (getTableConfig(r.foreignTable).name === "users") out.push(`${name}.${r.columns.map((c) => c.name).join(",")}`);
    }
  }
  return out.sort();
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Exec = Db | Tx;
const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
const redact = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !REDACT.test(k)));

export async function exportAccount(db: Exec, userId: string) {
  const data: Record<string, unknown[]> = {};
  const truncated: string[] = [];
  for (const [key, r] of Object.entries(USER_DATA_MAP)) {
    if (!r.export) continue;
    const [table, column] = key.split(".") as [string, string];
    const res = rowsOf(await db.execute(sql`select * from ${sql.identifier(table)} where ${sql.identifier(column)} = ${userId} limit ${EXPORT_ROW_LIMIT + 1}`));
    if (res.length > EXPORT_ROW_LIMIT) truncated.push(table);
    const list = res.slice(0, EXPORT_ROW_LIMIT).map(redact);
    if (list.length) data[table] = [...(data[table] ?? []), ...list];
  }
  // Records that belong to the person but aren't keyed by a user column.
  const extra = async (name: string, q: ReturnType<typeof sql>) => { const r = rowsOf(await db.execute(q)).map(redact); if (r.length) data[name] = r; };
  await extra("ledger_entries", sql`select * from ledger_entries where account_type = 'user' and account_id = ${userId} order by created_at limit ${EXPORT_ROW_LIMIT}`);
  await extra("messages", sql`select m.* from messages m join conversations c on c.id = m.conversation_id where c.user_id = ${userId} order by m.created_at limit ${EXPORT_ROW_LIMIT}`);
  await extra("support_case_events", sql`select e.* from support_case_events e join support_cases s on s.id = e.case_id where s.opened_by = ${userId} and e.internal = false order by e.created_at limit ${EXPORT_ROW_LIMIT}`);
  return {
    format: "vybe-account-export/1",
    exportedAt: new Date().toISOString(),
    notes: [
      "Everything VYBE holds that is linked to your account, as stored. Passwords, security codes and encrypted delivery details are not included.",
      "Prize delivery addresses are encrypted; you can see them on each prize's claim page.",
      "Businesses keep their own customer records (CRM notes); ask the business directly for those.",
      ...(truncated.length ? [`Only the latest ${EXPORT_ROW_LIMIT} rows are included for: ${truncated.join(", ")}. Contact support for the rest.`] : []),
    ],
    data,
  };
}

/** Why the account can't be deleted yet (empty = it can). */
export async function deletionBlockers(db: Exec, userId: string) {
  const blockers: { code: string; message: string; link?: string }[] = [];
  const [u] = await db.select({ role: users.platformRole }).from(users).where(eq(users.id, userId));
  if (u && u.role !== "user") blockers.push({ code: "staff", message: "VYBE staff accounts are closed by an administrator, not from settings." });
  const owned = await db.select({ id: businesses.id, name: businesses.name }).from(businesses).where(and(eq(businesses.ownerUserId, userId), ne(businesses.status, "closed")));
  for (const b of owned) blockers.push({ code: "business_owner", message: `You own ${b.name}. Transfer ownership to another team member or close the business first.`, link: `/studio/${b.id}/team` });
  const open = await db.select({ id: fulfillmentCases.id }).from(fulfillmentCases)
    .where(and(eq(fulfillmentCases.winnerUserId, userId), inArray(fulfillmentCases.status, ["claimed", "preparing", "shipped", "disputed"])));
  if (open.length) blockers.push({ code: "prize_in_progress", message: `You have ${open.length === 1 ? "a prize" : `${open.length} prizes`} being delivered. Wait until delivery is complete, or cancel the claim.`, link: "/me/rewards" });
  return blockers;
}

export async function eraseAccount(tx: Tx, userId: string, now = new Date()) {
  const counts: Record<string, number> = {};
  const n = (k: string, v: number) => { if (v) counts[k] = (counts[k] ?? 0) + v; };
  for (const [key, r] of Object.entries(USER_DATA_MAP)) {
    if (r.erase !== "delete") continue;
    const [table, column] = key.split(".") as [string, string];
    n(table, rowsOf(await tx.execute(sql`delete from ${sql.identifier(table)} where ${sql.identifier(column)} = ${userId} returning 1`)).length);
  }
  for (const t of VIEWER_KEY_TABLES) {
    n(t, rowsOf(await tx.execute(sql`delete from ${sql.identifier(t)} where viewer_key in (${userId}, ${`u:${userId}`}) returning 1`)).length);
  }
  n("comments", (await tx.update(comments).set({ status: "deleted", body: "" }).where(eq(comments.userId, userId)).returning({ id: comments.id })).length);
  n("live_messages", (await tx.update(liveMessages).set({ status: "removed", body: "" }).where(eq(liveMessages.userId, userId)).returning({ id: liveMessages.id })).length);
  n("videos", (await tx.update(videos).set({ status: "deleted" }).where(and(eq(videos.ownerUserId, userId), isNull(videos.businessId), ne(videos.status, "deleted"))).returning({ id: videos.id })).length);
  n("bookings", (await tx.update(bookings).set({ status: "cancelled", cancelledBy: "customer", cancelReason: "The customer deleted their VYBE account.", customerNote: null })
    .where(and(eq(bookings.customerId, userId), inArray(bookings.status, ["requested", "confirmed"]), gt(bookings.startAt, now))).returning({ id: bookings.id })).length);
  n("affiliate_links", (await tx.update(affiliateLinks).set({ status: "removed" }).where(and(eq(affiliateLinks.creatorId, userId), notInArray(affiliateLinks.status, ["removed", "rejected"]))).returning({ id: affiliateLinks.id })).length);
  n("business_members", (await tx.update(businessMembers).set({ status: "removed" }).where(and(eq(businessMembers.userId, userId), ne(businessMembers.status, "removed"))).returning({ userId: businessMembers.userId })).length);
  n("crm_contacts", (await tx.update(crmContacts).set({ userId: null }).where(eq(crmContacts.userId, userId)).returning({ id: crmContacts.id })).length);
  const tag = userId.replace(/-/g, "").slice(0, 12);
  await tx.update(userProfiles).set({ handle: `deleted-${tag}`, displayName: "Deleted account", avatarUrl: null, bio: null, interests: [], privateAccount: true }).where(eq(userProfiles.userId, userId));
  await tx.update(users).set({
    email: `deleted-${userId}@deleted.invalid`, emailVerifiedAt: null, passwordHash: `!deleted:${randomBytes(16).toString("hex")}`, birthDate: "1900-01-01",
    timeZone: null, lastLoginAt: null, status: "deleted",
  }).where(eq(users.id, userId));
  return counts;
}

const deleteSchema = z.object({
  password: z.string().min(1).max(200),
  confirm: z.literal("DELETE", { message: "Type DELETE to confirm" }),
});

export const privacyRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/me/export", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } }, schema: { tags: ["me"] } }, async (req, reply) => {
    const u = requireStepUp(req);
    const body = await exportAccount(db, u.id);
    await audit(db, req, { action: "account.exported", targetType: "user", targetId: u.id });
    return reply.header("content-disposition", `attachment; filename="vybe-data-${now10()}.json"`).header("cache-control", "no-store").send(body);
  });

  app.get("/me/deletion", { schema: { tags: ["me"] } }, async (req) => {
    const u = requireStepUp(req);
    const blockers = await deletionBlockers(db, u.id);
    const kept = [...new Set(Object.values(USER_DATA_MAP).filter((r) => r.erase === "keep" && r.export).map((r) => r.why))];
    return { canDelete: blockers.length === 0, blockers, kept };
  });

  app.post("/me/delete", { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } }, schema: { tags: ["me"], body: deleteSchema } }, async (req, reply) => {
    const u = requireStepUp(req);
    const [row] = await db.select().from(users).where(eq(users.id, u.id));
    if (!(await verifyPassword(req.body.password, row!.passwordHash))) throw invalid("Your password is incorrect", [{ path: "password", message: "Incorrect" }]);
    const counts = await db.transaction(async (tx) => {
      const blockers = await deletionBlockers(tx, u.id);
      if (blockers.length) throw conflict(blockers.map((b) => b.message).join(" "));
      return eraseAccount(tx, u.id);
    });
    // Recorded without personal details: the user row is already anonymized.
    await audit(db, req, { action: "account.deleted", targetType: "user", targetId: u.id, metadata: { counts } });
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });
};

const now10 = () => new Date().toISOString().slice(0, 10);

