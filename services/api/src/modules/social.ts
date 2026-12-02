import { businessFollows, businessMembers, businesses, comments, moderationCases, userProfiles, videoLikes, videoMetricsDaily, videoSaves, videoViewDedupe, videos, shareEvents, shareVisits, competitionEntries, competitions } from "@vybe/db";
import { commentSchema, reportSchema, viewEventSchema, shareEventSchema } from "@vybe/domain";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { audit } from "../lib/audit";
import { forbidden, invalid, notFound } from "../lib/errors";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../lib/session";
import type { ModulePlugin } from "./types";
import { bumpBusiness } from "../lib/metrics";
import { notify } from "../lib/notify";
import { targetExists } from "./trust/service";
import { decodeCursor, encodeCursor, hydrate, publicEligibility, videoSelect } from "./videos/query";

const idParam = z.object({ id: z.string().uuid() });
const today = () => new Date().toISOString().slice(0, 10);

type MetricCol = "likes" | "saves" | "comments" | "shares";

export const socialRoutes: ModulePlugin = async (app, { db, config, services }) => {
  /** The video must be visible to this viewer to interact with it. */
  async function visibleVideo(req: AnyRequest, id: string) {
    const viewer = req.user;
    const [row] = await videoSelect(db).where(and(eq(videos.id, id), publicEligibility(viewer, viewer?.country ?? null))).limit(1);
    if (!row) throw notFound("Video");
    return row.v;
  }

  const COUNT_KEY = { likes: "likeCount", saves: "saveCount", comments: "commentCount", shares: "shareCount" } as const;
  async function bumpMetric(videoId: string, col: MetricCol, delta: 1 | -1) {
    const key = COUNT_KEY[col];
    await db.update(videos).set({ [key]: sql`greatest(${videos[key]} + ${delta}, 0)` }).where(eq(videos.id, videoId));
    if (delta > 0) {
      await db.insert(videoMetricsDaily).values({ videoId, day: today(), [col]: 1 })
        .onConflictDoUpdate({ target: [videoMetricsDaily.videoId, videoMetricsDaily.day], set: { [col]: sql`${videoMetricsDaily[col]} + 1` } });
    }
  }

  /** Competition entrants hear when their entry's views pass a milestone (once per milestone). */
  const ENTRY_MILESTONES = [10, 100, 1000, 10000, 100000];
  async function entryMilestone(videoId: string, views: number) {
    const [e] = await db.select({ id: competitionEntries.id, userId: competitionEntries.userId, title: competitions.title }).from(competitionEntries)
      .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
      .where(and(eq(competitionEntries.videoId, videoId), inArray(competitionEntries.status, ["submitted", "accepted"]))).limit(1);
    if (!e) return;
    await notify(db, [e.userId], {
      type: "entry.milestone", title: `Your entry hit ${views.toLocaleString("en")} views 🎉`,
      body: `Your entry in ${e.title} is getting noticed. Share it again to keep it going.`,
      link: `/me/entries/${e.id}`, dedupeKey: `entry-milestone:${e.id}:${views}`,
    });
  }

  /** Replies notify the parent comment's author; comments on a business video notify its content team. */
  async function notifyComment(videoId: string, commentId: string, authorId: string, authorName: string, body: string, parentId: string | null) {
    const [v] = await db.select({ ownerUserId: videos.ownerUserId, businessId: videos.businessId }).from(videos).where(eq(videos.id, videoId));
    const preview = body.slice(0, 120);
    if (parentId) {
      const [parent] = await db.select({ userId: comments.userId }).from(comments).where(eq(comments.id, parentId));
      if (parent && parent.userId !== authorId) {
        await notify(db, [parent.userId], { type: "social.reply", title: `${authorName} replied to your comment`, body: preview, link: `/v/${videoId}`, dedupeKey: `reply:${commentId}` });
      }
    }
    if (v?.businessId) {
      const team = await db.select({ userId: businessMembers.userId }).from(businessMembers)
        .where(and(eq(businessMembers.businessId, v.businessId), eq(businessMembers.status, "active"), inArray(businessMembers.role, ["owner", "admin", "manager", "content_editor"])));
      await notify(db, team.map((t) => t.userId).filter((id) => id !== authorId), { type: "social.comment", title: `${authorName} commented on your video`, body: preview, link: `/v/${videoId}`, dedupeKey: `comment:${commentId}` });
    } else if (v && v.ownerUserId !== authorId && !parentId) {
      await notify(db, [v.ownerUserId], { type: "social.comment", title: `${authorName} commented on your video`, body: preview, link: `/v/${videoId}`, dedupeKey: `comment:${commentId}` });
    }
  }

  // ── Likes & saves (idempotent toggles) ──
  for (const [path, table, col] of [["like", videoLikes, "likes"], ["save", videoSaves, "saves"]] as const) {
    app.put(`/videos/:id/${path}`, { config: { rateLimit: { max: 120, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam } }, async (req) => {
      const user = requireUser(req);
      await visibleVideo(req, req.params.id);
      if (path === "like" && user.accountType === "business") {
        // Likes can decide engagement-judged competitions, so business accounts don't like entries.
        const [entry] = await db.select({ id: competitionEntries.id }).from(competitionEntries)
          .where(and(eq(competitionEntries.videoId, req.params.id), inArray(competitionEntries.status, ["submitted", "under_review", "accepted"]))).limit(1);
        if (entry) throw forbidden("Business accounts can't like competition entries. Use a personal account for that.");
      }
      const inserted = await db.insert(table).values({ userId: user.id, videoId: req.params.id }).onConflictDoNothing().returning();
      if (inserted.length) await bumpMetric(req.params.id, col, 1);
      const [v] = await db.select({ likes: videos.likeCount, saves: videos.saveCount }).from(videos).where(eq(videos.id, req.params.id));
      return { active: true, count: v![col] };
    });
    app.delete(`/videos/:id/${path}`, { config: { rateLimit: { max: 120, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam } }, async (req) => {
      const user = requireUser(req);
      const removed = await db.delete(table).where(and(eq(table.userId, user.id), eq(table.videoId, req.params.id))).returning();
      if (removed.length) await bumpMetric(req.params.id, col, -1);
      const [v] = await db.select({ likes: videos.likeCount, saves: videos.saveCount }).from(videos).where(eq(videos.id, req.params.id));
      if (!v) throw notFound("Video");
      return { active: false, count: v[col] };
    });
  }

  app.get("/me/saved", { schema: { tags: ["social"], querystring: z.object({ cursor: z.string().max(200).optional() }) } }, async (req) => {
    const user = requireUser(req);
    const c = decodeCursor<{ t: string }>(req.query.cursor);
    const saved = await db.select({ videoId: videoSaves.videoId, at: videoSaves.createdAt }).from(videoSaves)
      .where(and(eq(videoSaves.userId, user.id), c ? lt(videoSaves.createdAt, new Date(c.t)) : undefined))
      .orderBy(desc(videoSaves.createdAt)).limit(25);
    if (!saved.length) return { data: [], nextCursor: null };
    const rows = await videoSelect(db).where(and(inArray(videos.id, saved.map((s) => s.videoId)), publicEligibility(user, user.country)));
    const order = new Map(saved.map((s, i) => [s.videoId, i]));
    rows.sort((a, b) => order.get(a.v.id)! - order.get(b.v.id)!);
    return { data: await hydrate(db, user, rows), nextCursor: saved.length === 25 ? encodeCursor({ t: saved.at(-1)!.at.toISOString() }) : null };
  });

  // ── Comments ──
  app.get("/videos/:id/comments", { schema: { tags: ["social"], params: idParam, querystring: z.object({ cursor: z.string().max(200).optional() }) } }, async (req) => {
    await visibleVideo(req, req.params.id);
    const c = decodeCursor<{ t: string }>(req.query.cursor);
    const top = await db.select({ c: comments, p: userProfiles }).from(comments).innerJoin(userProfiles, eq(userProfiles.userId, comments.userId))
      .where(and(eq(comments.videoId, req.params.id), isNull(comments.parentId), eq(comments.status, "visible"), c ? lt(comments.createdAt, new Date(c.t)) : undefined))
      .orderBy(desc(comments.createdAt)).limit(21);
    const page = top.slice(0, 20);
    const replies = page.length
      ? await db.select({ c: comments, p: userProfiles }).from(comments).innerJoin(userProfiles, eq(userProfiles.userId, comments.userId))
          .where(and(inArray(comments.parentId, page.map((x) => x.c.id)), eq(comments.status, "visible"))).orderBy(asc(comments.createdAt))
      : [];
    const dto = (x: (typeof top)[number]) => ({
      id: x.c.id, body: x.c.body, createdAt: x.c.createdAt, parentId: x.c.parentId,
      author: { handle: x.p.handle, displayName: x.p.displayName, avatarUrl: x.p.avatarUrl }, isYours: req.user?.id === x.c.userId,
    });
    return {
      data: page.map((x) => ({ ...dto(x), replies: replies.filter((r) => r.c.parentId === x.c.id).map(dto) })),
      nextCursor: top.length > 20 ? encodeCursor({ t: page.at(-1)!.c.createdAt.toISOString() }) : null,
    };
  });

  app.post("/videos/:id/comments", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam, body: commentSchema } }, async (req, reply) => {
    const user = requireUser(req);
    if (user.status !== "active") throw forbidden("Your account can't comment right now.");
    await visibleVideo(req, req.params.id);
    if (req.body.parentId) {
      const [parent] = await db.select().from(comments).where(and(eq(comments.id, req.body.parentId), eq(comments.videoId, req.params.id))).limit(1);
      if (!parent || parent.status !== "visible") throw invalid("You can't reply to that comment.");
      if (parent.parentId) throw invalid("Replies can only be one level deep.");
    }
    const verdict = await services.moderation.reviewText(req.body.body);
    if (verdict.status === "rejected") throw invalid("This comment goes against our community guidelines.");
    const status = verdict.status === "flagged" ? "hidden" : "visible";
    const [created] = await db.insert(comments).values({ videoId: req.params.id, userId: user.id, parentId: req.body.parentId ?? null, body: req.body.body, status }).returning();
    if (status === "visible") {
      await bumpMetric(req.params.id, "comments", 1);
      await notifyComment(req.params.id, created!.id, user.id, user.displayName, req.body.body, req.body.parentId ?? null);
    } else await db.insert(moderationCases).values({ targetType: "comment", targetId: created!.id, source: "automated", reason: verdict.reason ?? "flagged" });
    return reply.status(201).send({
      comment: {
        id: created!.id, body: created!.body, createdAt: created!.createdAt, parentId: created!.parentId, status,
        author: { handle: user.handle, displayName: user.displayName, avatarUrl: null }, isYours: true, replies: [],
      },
      ...(status === "hidden" ? { notice: "Your comment is being reviewed before it appears." } : {}),
    });
  });

  app.delete("/comments/:id", { schema: { tags: ["social"], params: idParam } }, async (req, reply) => {
    const user = requireUser(req);
    const [row] = await db.select({ c: comments, v: videos }).from(comments).innerJoin(videos, eq(videos.id, comments.videoId)).where(eq(comments.id, req.params.id)).limit(1);
    if (!row || row.c.status === "deleted") throw notFound("Comment");
    let action: "deleted" | "hidden";
    if (row.c.userId === user.id) action = "deleted";
    else if (row.v.ownerUserId === user.id) action = "hidden";
    else if (row.v.businessId) {
      await requireBusinessAccess(db, req, row.v.businessId, "content.manage").catch(() => { throw notFound("Comment"); });
      action = "hidden";
    } else throw notFound("Comment");
    await db.update(comments).set({ status: action }).where(eq(comments.id, row.c.id));
    if (row.c.status === "visible") await bumpMetric(row.v.id, "comments", -1);
    if (action === "hidden") await audit(db, req, { action: "comment.hidden", targetType: "comment", targetId: row.c.id, businessId: row.v.businessId });
    return reply.status(204).send();
  });

  // ── Follow businesses ──
  app.put("/businesses/:id/follow", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [b] = await db.select({ id: businesses.id, status: businesses.status }).from(businesses).where(eq(businesses.id, req.params.id)).limit(1);
    if (!b || b.status !== "active") throw notFound("Business");
    const added = await db.insert(businessFollows).values({ userId: user.id, businessId: b.id }).onConflictDoNothing().returning();
    if (added.length) await bumpBusiness(db, b.id, { follows: 1 });
    return { following: true, followers: await followerCount(b.id) };
  });
  app.delete("/businesses/:id/follow", { schema: { tags: ["social"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const removed = await db.delete(businessFollows).where(and(eq(businessFollows.userId, user.id), eq(businessFollows.businessId, req.params.id))).returning();
    if (removed.length) await bumpBusiness(db, req.params.id, { unfollows: 1 });
    return { following: false, followers: await followerCount(req.params.id) };
  });
  async function followerCount(businessId: string) {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(businessFollows).where(eq(businessFollows.businessId, businessId));
    return r?.n ?? 0;
  }

  app.get("/me/following", { schema: { tags: ["social"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ b: businesses }).from(businessFollows).innerJoin(businesses, eq(businesses.id, businessFollows.businessId))
      .where(and(eq(businessFollows.userId, user.id), eq(businesses.status, "active"))).orderBy(desc(businessFollows.createdAt)).limit(200);
    return { data: rows.map(({ b }) => ({ id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, tagline: b.tagline, verificationStatus: b.verificationStatus })) };
  });

  // ── Views & shares (anonymous allowed; privacy-safe viewer key) ──
  app.post("/videos/:id/views", { config: { rateLimit: { max: 90, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam, body: viewEventSchema } }, async (req, reply) => {
    await visibleVideo(req, req.params.id);
    const { watchMs, completed } = req.body;
    const qualified = watchMs >= 2000; // documented "qualified view" threshold
    const viewerKey = req.user
      ? `u:${req.user.id}`
      : `a:${createHmac("sha256", config.sessionSecret).update(`${req.ip}|${req.headers["user-agent"] ?? ""}`).digest("base64url").slice(0, 22)}`;
    let unique = 0;
    if (qualified) {
      const ins = await db.insert(videoViewDedupe).values({ videoId: req.params.id, viewerKey, day: today() }).onConflictDoNothing().returning();
      unique = ins.length;
      const [after] = await db.update(videos).set({ viewCount: sql`${videos.viewCount} + 1` }).where(eq(videos.id, req.params.id)).returning({ views: videos.viewCount });
      if (after && ENTRY_MILESTONES.includes(after.views)) await entryMilestone(req.params.id, after.views);
    }
    await db.insert(videoMetricsDaily)
      .values({ videoId: req.params.id, day: today(), views: qualified ? 1 : 0, uniqueViewers: unique, watchMs, completions: completed ? 1 : 0 })
      .onConflictDoUpdate({
        target: [videoMetricsDaily.videoId, videoMetricsDaily.day],
        set: {
          views: sql`${videoMetricsDaily.views} + ${qualified ? 1 : 0}`,
          uniqueViewers: sql`${videoMetricsDaily.uniqueViewers} + ${unique}`,
          watchMs: sql`${videoMetricsDaily.watchMs} + ${watchMs}`,
          completions: sql`${videoMetricsDaily.completions} + ${completed ? 1 : 0}`,
        },
      });
    return reply.status(202).send({ counted: qualified });
  });

  app.post("/videos/:id/shares", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam } }, async (req, reply) => {
    // Older clients send no body (counted as "other"); an unknown platform is rejected.
    const parsed = shareEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw invalid("Unknown share platform.");
    await visibleVideo(req, req.params.id);
    await bumpMetric(req.params.id, "shares", 1);
    await db.insert(shareEvents).values({ videoId: req.params.id, userId: req.user?.id ?? null, channel: parsed.data.channel });
    return reply.status(202).send({ ok: true });
  });

  /** Someone opened a video (or its entry page) from a shared link: counts by platform for the creator's stats. */
  app.post("/videos/:id/visits", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["social"], params: idParam } }, async (req, reply) => {
    const parsed = shareEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw invalid("Unknown share platform.");
    await visibleVideo(req, req.params.id);
    await db.insert(shareVisits).values({ videoId: req.params.id, channel: parsed.data.channel });
    return reply.status(202).send({ ok: true });
  });

  // ── Reports (intake; review queue arrives in M7) ──
  app.post("/reports", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } }, schema: { tags: ["trust"], body: reportSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const { targetType, targetId, reason, details } = req.body;
    const exists = await targetExists(db, targetType, targetId);
    if (!exists) throw notFound("Reported item");
    const inserted = await db.insert(moderationCases).values({ targetType, targetId, reporterId: user.id, reason, details }).onConflictDoNothing().returning({ id: moderationCases.id });
    return reply.status(inserted.length ? 201 : 200).send({ received: true, duplicate: inserted.length === 0 });
  });
};
