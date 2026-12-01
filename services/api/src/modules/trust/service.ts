import {
  adCampaigns, businesses, communities, communityPosts, comments, conversations, enforcementActions, liveEvents, liveMessages, messages, broadcasts, reviews, sessions, stories, userProfiles, users, videos,
  type Db,
} from "@vybe/db";
import { escalationFor, STRIKE_ACTIONS, STRIKE_POLICY, type ModerationAction, type ModerationTarget } from "@vybe/domain";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { mediaUrl } from "../../lib/media-url";
import { notify } from "../../lib/notify";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;
const DAY = 86_400_000;

export interface TargetInfo {
  exists: boolean;
  /** Short, staff-only preview of the reported content. */
  preview: { title: string; body?: string; imageUrl?: string | null; link?: string | null; state?: string };
  subjectUserId: string | null;
  subjectBusinessId: string | null;
}

/** Resolve a moderation target: preview for reviewers + who is accountable for it. */
export async function loadTarget(db: Tx, type: ModerationTarget, id: string): Promise<TargetInfo> {
  const none: TargetInfo = { exists: false, preview: { title: "Not found" }, subjectUserId: null, subjectBusinessId: null };
  switch (type) {
    case "video": {
      const [v] = await db.select().from(videos).where(eq(videos.id, id));
      if (!v) return none;
      return { exists: true, preview: { title: v.caption.slice(0, 140) || "(no caption)", link: `/v/${v.id}`, state: `${v.status} · ${v.moderationStatus}` }, subjectUserId: v.ownerUserId, subjectBusinessId: v.businessId };
    }
    case "comment": {
      const [c] = await db.select({ c: comments, v: videos }).from(comments).innerJoin(videos, eq(videos.id, comments.videoId)).where(eq(comments.id, id));
      if (!c) return none;
      return { exists: true, preview: { title: "Comment", body: c.c.body, link: `/v/${c.v.id}`, state: c.c.status }, subjectUserId: c.c.userId, subjectBusinessId: null };
    }
    case "message": {
      const [m] = await db.select({ m: messages, c: conversations }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(eq(messages.id, id));
      if (!m) return none;
      return { exists: true, preview: { title: `Message (${m.m.side === "business" ? "from business" : "from customer"})`, body: m.m.body, state: m.m.status }, subjectUserId: m.m.senderUserId, subjectBusinessId: m.m.side === "business" ? m.c.businessId : null };
    }
    case "conversation": {
      const [c] = await db.select().from(conversations).where(eq(conversations.id, id));
      if (!c) return none;
      return { exists: true, preview: { title: "Conversation", body: c.subject ?? undefined, state: c.status }, subjectUserId: c.userId, subjectBusinessId: c.businessId };
    }
    case "broadcast": {
      const [b] = await db.select().from(broadcasts).where(eq(broadcasts.id, id));
      if (!b) return none;
      const [biz] = await db.select({ owner: businesses.ownerUserId }).from(businesses).where(eq(businesses.id, b.businessId));
      return { exists: true, preview: { title: b.title, body: b.body, state: b.status }, subjectUserId: biz?.owner ?? null, subjectBusinessId: b.businessId };
    }
    case "business": {
      const [b] = await db.select().from(businesses).where(eq(businesses.id, id));
      if (!b) return none;
      return { exists: true, preview: { title: b.name, body: b.tagline ?? undefined, link: `/b/${b.slug}`, imageUrl: b.logoUrl, state: `${b.status} · ${b.verificationStatus}` }, subjectUserId: b.ownerUserId, subjectBusinessId: b.id };
    }
    case "user": {
      const [u] = await db.select({ u: users, p: userProfiles }).from(users).innerJoin(userProfiles, eq(userProfiles.userId, users.id)).where(eq(users.id, id));
      if (!u) return none;
      return { exists: true, preview: { title: `${u.p.displayName} (@${u.p.handle})`, body: u.p.bio ?? undefined, state: u.u.status }, subjectUserId: u.u.id, subjectBusinessId: null };
    }
    case "story": {
      const [s] = await db.select().from(stories).where(eq(stories.id, id));
      if (!s) return none;
      return { exists: true, preview: { title: s.caption || "Story", imageUrl: mediaUrl(s.mediaAssetId), state: s.status }, subjectUserId: s.createdBy, subjectBusinessId: s.businessId };
    }
    case "live_event": {
      const [e] = await db.select().from(liveEvents).where(eq(liveEvents.id, id));
      if (!e) return none;
      return { exists: true, preview: { title: e.title, body: e.description, link: `/live/${e.id}`, state: e.status }, subjectUserId: e.createdBy, subjectBusinessId: e.businessId };
    }
    case "live_message": {
      const [m] = await db.select().from(liveMessages).where(eq(liveMessages.id, id));
      if (!m) return none;
      return { exists: true, preview: { title: "Live chat message", body: m.body, link: `/live/${m.eventId}`, state: m.status }, subjectUserId: m.userId, subjectBusinessId: null };
    }
    case "ad": {
      const [a] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, id));
      if (!a) return none;
      return { exists: true, preview: { title: a.name, link: `/v/${a.videoId}`, state: a.status }, subjectUserId: a.createdBy, subjectBusinessId: a.businessId };
    }
    case "review": {
      const [r] = await db.select({ r: reviews, slug: businesses.slug }).from(reviews).innerJoin(businesses, eq(businesses.id, reviews.businessId)).where(eq(reviews.id, id));
      if (!r) return none;
      return { exists: true, preview: { title: `Review (${r.r.rating}/5)`, body: r.r.body, link: `/b/${r.slug}?tab=reviews`, state: r.r.status }, subjectUserId: r.r.userId, subjectBusinessId: null };
    }
    case "community_post": {
      const [p] = await db.select({ p: communityPosts, slug: communities.slug, name: communities.name }).from(communityPosts).innerJoin(communities, eq(communities.id, communityPosts.communityId)).where(eq(communityPosts.id, id));
      if (!p) return none;
      return { exists: true, preview: { title: `Post in ${p.name}`, body: p.p.body, link: `/communities/${p.slug}`, state: p.p.status }, subjectUserId: p.p.authorUserId, subjectBusinessId: null };
    }
  }
}

/** Apply a decision to the content/account. Returns false for no-op decisions (dismiss). */
export async function applyAction(db: Tx, type: ModerationTarget, id: string, action: ModerationAction, t: TargetInfo, now = new Date()) {
  switch (action) {
    case "dismiss": return false;
    case "approve":
      if (type === "video") await db.update(videos).set({ moderationStatus: "approved", moderationReason: null }).where(eq(videos.id, id));
      if (type === "message") await db.update(messages).set({ status: "visible" }).where(eq(messages.id, id));
      if (type === "review") await db.update(reviews).set({ status: "visible" }).where(eq(reviews.id, id));
      return true;
    case "remove":
      if (type === "video") await db.update(videos).set({ moderationStatus: "rejected", moderationReason: "Removed by VYBE Trust & Safety" }).where(eq(videos.id, id));
      if (type === "comment") await db.update(comments).set({ status: "hidden" }).where(eq(comments.id, id));
      if (type === "message") await db.update(messages).set({ status: "removed" }).where(eq(messages.id, id));
      if (type === "story") await db.update(stories).set({ status: "removed" }).where(eq(stories.id, id));
      if (type === "live_message") await db.update(liveMessages).set({ status: "removed" }).where(eq(liveMessages.id, id));
      if (type === "live_event") {
        await db.update(liveEvents).set({ status: sql`case when ${liveEvents.status} = 'live' then 'stopped' else 'cancelled' end`, endedAt: now, stopReason: "Removed by VYBE Trust & Safety" })
          .where(and(eq(liveEvents.id, id), sql`${liveEvents.status} in ('scheduled','live')`));
      }
      if (type === "ad") await db.update(adCampaigns).set({ status: "rejected", reviewNote: "Removed by VYBE Trust & Safety" }).where(eq(adCampaigns.id, id));
      if (type === "review") await db.update(reviews).set({ status: "hidden" }).where(eq(reviews.id, id));
      if (type === "community_post") await db.update(communityPosts).set({ status: "removed", moderationReason: "Removed by VYBE Trust & Safety" }).where(eq(communityPosts.id, id));
      return true;
    case "restrict_account":
    case "suspend_account":
      if (!t.subjectUserId) return false;
      await db.update(users).set({ status: action === "suspend_account" ? "suspended" : "restricted" }).where(eq(users.id, t.subjectUserId));
      if (action === "suspend_account") await db.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, t.subjectUserId), isNull(sessions.revokedAt)));
      return true;
    case "restrict_business":
    case "suspend_business":
      if (!t.subjectBusinessId) return false;
      await db.update(businesses).set({ status: action === "suspend_business" ? "suspended" : "restricted" }).where(eq(businesses.id, t.subjectBusinessId));
      return true;
  }
}

/** Undo an enforcement (overturned appeal). Only reverses state the action itself set. */
export async function reverseAction(db: Tx, e: typeof enforcementActions.$inferSelect) {
  const id = e.targetId;
  switch (e.action) {
    case "remove":
      if (e.targetType === "video") await db.update(videos).set({ moderationStatus: "approved", moderationReason: null }).where(and(eq(videos.id, id), eq(videos.moderationStatus, "rejected")));
      if (e.targetType === "comment") await db.update(comments).set({ status: "visible" }).where(and(eq(comments.id, id), eq(comments.status, "hidden")));
      if (e.targetType === "message") await db.update(messages).set({ status: "visible" }).where(and(eq(messages.id, id), eq(messages.status, "removed")));
      if (e.targetType === "story") await db.update(stories).set({ status: "active" }).where(and(eq(stories.id, id), eq(stories.status, "removed")));
      if (e.targetType === "live_message") await db.update(liveMessages).set({ status: "visible" }).where(eq(liveMessages.id, id));
      if (e.targetType === "review") await db.update(reviews).set({ status: "visible" }).where(and(eq(reviews.id, id), eq(reviews.status, "hidden")));
      if (e.targetType === "community_post") await db.update(communityPosts).set({ status: "visible", moderationReason: null }).where(and(eq(communityPosts.id, id), eq(communityPosts.status, "removed")));
      if (e.targetType === "ad") await db.update(adCampaigns).set({ status: "paused", reviewNote: "Reinstated after appeal — resume when ready" }).where(and(eq(adCampaigns.id, id), eq(adCampaigns.status, "rejected")));
      break;
    case "restrict_account":
    case "suspend_account":
      if (e.subjectUserId) await db.update(users).set({ status: "active" }).where(and(eq(users.id, e.subjectUserId), eq(users.status, e.action === "suspend_account" ? "suspended" : "restricted")));
      break;
    case "restrict_business":
    case "suspend_business":
      if (e.subjectBusinessId) await db.update(businesses).set({ status: "active" }).where(and(eq(businesses.id, e.subjectBusinessId), eq(businesses.status, e.action === "suspend_business" ? "suspended" : "restricted")));
      break;
  }
}

/** Active (not reversed) strikes in the rolling window, for a person or a business. */
export async function activeStrikes(db: Tx, subject: { userId?: string | null; businessId?: string | null }, now = new Date()) {
  const since = new Date(now.getTime() - STRIKE_POLICY.windowDays * DAY);
  const who = subject.businessId ? eq(enforcementActions.subjectBusinessId, subject.businessId) : eq(enforcementActions.subjectUserId, subject.userId!);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(enforcementActions)
    .where(and(who, eq(enforcementActions.strike, true), isNull(enforcementActions.reversedAt), gt(enforcementActions.decidedAt, since)));
  return r?.n ?? 0;
}

/** Repeat-offender policy: escalate automatically (recorded as automatic enforcement; appealable). */
export async function applyRepeatOffenderPolicy(db: Tx, t: TargetInfo, now = new Date()) {
  const results: string[] = [];
  for (const kind of ["user", "business"] as const) {
    const subjectId = kind === "user" ? t.subjectUserId : t.subjectBusinessId;
    if (!subjectId) continue;
    const strikes = await activeStrikes(db, kind === "user" ? { userId: subjectId } : { businessId: subjectId }, now);
    const level = escalationFor(strikes);
    if (level === "none") continue;
    const [row] = kind === "user"
      ? await db.select({ status: users.status }).from(users).where(eq(users.id, subjectId))
      : await db.select({ status: businesses.status }).from(businesses).where(eq(businesses.id, subjectId));
    const target = level === "suspend" ? "suspended" : "restricted";
    if (!row || row.status === target || row.status === "suspended" || row.status === "deleted" || row.status === "closed") continue;
    const action = (kind === "user" ? (level === "suspend" ? "suspend_account" : "restrict_account") : (level === "suspend" ? "suspend_business" : "restrict_business")) as ModerationAction;
    const info: TargetInfo = { ...t, subjectUserId: kind === "user" ? subjectId : t.subjectUserId, subjectBusinessId: kind === "business" ? subjectId : null };
    await applyAction(db, kind, subjectId, action, info, now);
    const [e] = await db.insert(enforcementActions).values({
      targetType: kind, targetId: subjectId, subjectUserId: kind === "user" ? subjectId : t.subjectUserId, subjectBusinessId: kind === "business" ? subjectId : null,
      action, policy: "Repeat violations", note: `${strikes} violations in ${STRIKE_POLICY.windowDays} days triggered an automatic ${level}.`, strike: false, automatic: true, decidedAt: now,
    }).returning();
    if (t.subjectUserId) await notifyEnforcement(db, t.subjectUserId, e!);
    results.push(action);
  }
  return results;
}

const ACTION_TEXT: Record<string, string> = {
  remove: "We removed your content", restrict_account: "Your account was restricted", suspend_account: "Your account was suspended",
  restrict_business: "Your business was restricted", suspend_business: "Your business was suspended", approve: "Your content was approved",
};

/** Transparent enforcement: tell the person what happened, why, and how to appeal. */
export async function notifyEnforcement(db: Tx, userId: string, e: typeof enforcementActions.$inferSelect) {
  if (!ACTION_TEXT[e.action] || e.action === "approve") return;
  await notify(db, [userId], {
    type: "security.enforcement", title: ACTION_TEXT[e.action]!, body: `${e.policy}: ${e.note} You can appeal within 30 days.`, link: "/me/appeals", dedupeKey: `enforcement:${e.id}`,
  });
}

/** Does a report target exist? (used by POST /reports) */
export async function targetExists(db: Tx, type: ModerationTarget, id: string) {
  return (await loadTarget(db, type, id)).exists;
}

