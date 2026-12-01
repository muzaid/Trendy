import { mediaAssets, moderationCases, videoMetricsDaily, videos, type Db } from "@vybe/db";
import { createVideoSchema, extractHashtags, updateVideoSchema } from "@vybe/domain";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { forbidden, invalid, notFound } from "../../lib/errors";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../../lib/session";
import type { ModulePlugin } from "../types";
import { setVideoTags } from "../catalog/service";
import { decodeCursor, encodeCursor, hydrate, publicEligibility, videoSelect } from "./query";

const idParam = z.object({ id: z.string().uuid() });
const pageQuery = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(30).default(12) });

/** Who may edit a video: its owner, or a business member with content.manage. */
async function loadEditable(db: Db, req: AnyRequest, id: string) {
  const user = requireUser(req);
  const [v] = await db.select().from(videos).where(eq(videos.id, id)).limit(1);
  if (!v || v.status === "deleted") throw notFound("Video");
  if (v.ownerUserId === user.id && !v.businessId) return v;
  if (v.businessId) {
    const access = await requireBusinessAccess(db, req, v.businessId).catch(() => null);
    if (access && (access.permissions.has("content.manage") || (v.ownerUserId === user.id && access.permissions.has("content.publish")))) return v;
  }
  throw notFound("Video");
}

export const videoRoutes: ModulePlugin = async (app, { db, services }) => {
  async function moderate(caption: string, hashtags: string[]) {
    return services.moderation.reviewVideo({ caption, hashtags });
  }

  // ── Create (draft or publish) ──
  app.post("/videos", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["videos"], body: createVideoSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const input = req.body;
    let country = user.country;
    if (input.businessId) {
      const access = await requireBusinessAccess(db, req, input.businessId, "content.publish");
      country = access.business.country;
    } else if (input.visibility === "followers") {
      throw invalid("Followers-only visibility is available for business videos.");
    }
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, input.mediaAssetId)).limit(1);
    if (!asset || asset.ownerUserId !== user.id || asset.kind !== "video") throw notFound("Uploaded video");
    if (asset.status !== "ready") throw invalid(asset.status === "failed" ? `This upload failed: ${asset.failureReason ?? "unknown error"}` : "This video is still processing.");
    if ((asset.businessId ?? null) !== (input.businessId ?? null)) throw invalid("Upload and video must belong to the same account.");
    const [already] = await db.select({ id: videos.id }).from(videos).where(eq(videos.mediaAssetId, asset.id)).limit(1);
    if (already) throw invalid("This upload is already attached to a video.");

    // A reused sound must come from a video this person can watch; chains always point at the original.
    let soundVideoId: string | null = null;
    if (input.soundVideoId) {
      const [src] = await videoSelect(db).where(and(eq(videos.id, input.soundVideoId), publicEligibility(req.user, user.country))).limit(1);
      if (!src || src.v.visibility !== "public") throw invalid("That sound isn't available.");
      soundVideoId = src.v.soundVideoId ?? src.v.id;
    }
    let cover: typeof mediaAssets.$inferSelect | undefined;
    if (input.coverAssetId) {
      [cover] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, input.coverAssetId)).limit(1);
      if (!cover || cover.ownerUserId !== user.id || cover.kind !== "image" || cover.status !== "ready" || (cover.businessId ?? null) !== (input.businessId ?? null)) throw invalid("That cover image isn't available.");
    }

    const hashtags = extractHashtags(input.caption);
    const verdict = input.publish ? await moderate(input.caption, hashtags) : null;
    if (verdict?.status === "rejected") throw invalid(`This caption can't be published: ${verdict.reason}.`);

    const [video] = await db.transaction(async (tx) => {
      const rows = await tx.insert(videos).values({
        ownerUserId: user.id, businessId: input.businessId ?? null, mediaAssetId: asset.id, caption: input.caption, altText: input.altText,
        hashtags, visibility: input.visibility, isSponsored: input.isSponsored, country, allowedCountries: input.allowedCountries ?? null,
        status: input.publish ? "published" : "draft",
        moderationStatus: verdict ? (verdict.status === "approved" ? "approved" : "flagged") : "pending",
        moderationReason: verdict?.reason ?? null,
        publishedAt: input.publish ? new Date() : null,
        soundVideoId,
      }).returning();
      if (cover) await tx.update(mediaAssets).set({ posterAssetId: cover.id }).where(eq(mediaAssets.id, asset.id));
      if (verdict?.status === "flagged") {
        await tx.insert(moderationCases).values({ targetType: "video", targetId: rows[0]!.id, source: "automated", reason: verdict.reason ?? "flagged", details: `provider=${verdict.provider}` });
      }
      if (input.productIds?.length) await setVideoTags(tx, rows[0]!.id, input.businessId ?? null, input.productIds);
      return rows;
    });
    await audit(db, req, { action: input.publish ? "video.published" : "video.drafted", targetType: "video", targetId: video!.id, businessId: video!.businessId, metadata: { moderation: video!.moderationStatus } });
    return reply.status(201).send({ video: { id: video!.id, status: video!.status, moderationStatus: video!.moderationStatus, moderationReason: video!.moderationReason } });
  });

  // ── Read one ──
  app.get("/videos/:id", { schema: { tags: ["videos"], params: idParam } }, async (req) => {
    const viewer = req.user;
    const [row] = await videoSelect(db).where(and(eq(videos.id, req.params.id), publicEligibility(viewer, viewer?.country ?? null))).limit(1);
    if (row) return { video: (await hydrate(db, viewer, [row]))[0] };
    // Owners and their team can preview non-public videos.
    if (viewer) {
      const editable = await loadEditable(db, req, req.params.id).catch(() => null);
      if (editable) {
        const [own] = await videoSelect(db).where(eq(videos.id, editable.id)).limit(1);
        if (own) return { video: (await hydrate(db, viewer, [own]))[0], preview: true };
      }
    }
    throw notFound("Video");
  });

  // ── Update / publish / archive ──
  app.patch("/videos/:id", { schema: { tags: ["videos"], params: idParam, body: updateVideoSchema } }, async (req) => {
    const v = await loadEditable(db, req, req.params.id);
    const patch: Partial<typeof videos.$inferInsert> = {};
    const body = req.body;
    if (body.caption !== undefined) { patch.caption = body.caption; patch.hashtags = extractHashtags(body.caption); }
    if (body.altText !== undefined) patch.altText = body.altText;
    if (body.isSponsored !== undefined) patch.isSponsored = body.isSponsored;
    if (body.visibility !== undefined) {
      if (body.visibility === "followers" && !v.businessId) throw invalid("Followers-only visibility is available for business videos.");
      patch.visibility = body.visibility;
    }
    if (body.status) {
      if (v.moderationStatus === "rejected" && body.status === "published") throw forbidden("This video was rejected by moderation and can't be republished.");
      patch.status = body.status;
      if (body.status === "published" && !v.publishedAt) patch.publishedAt = new Date();
    }
    // Any caption change, or publishing an unreviewed draft, goes back through moderation.
    const nextCaption = patch.caption ?? v.caption;
    const willBePublished = (patch.status ?? v.status) === "published";
    if (willBePublished && (patch.caption !== undefined || v.moderationStatus === "pending")) {
      const verdict = await moderate(nextCaption, patch.hashtags ?? v.hashtags);
      if (verdict.status === "rejected") throw invalid(`This caption can't be published: ${verdict.reason}.`);
      patch.moderationStatus = verdict.status === "approved" ? "approved" : "flagged";
      patch.moderationReason = verdict.reason ?? null;
      if (verdict.status === "flagged") {
        await db.insert(moderationCases).values({ targetType: "video", targetId: v.id, source: "automated", reason: verdict.reason ?? "flagged" })
          .onConflictDoNothing();
      }
    }
    const [updated] = await db.update(videos).set(patch).where(eq(videos.id, v.id)).returning();
    await audit(db, req, { action: "video.updated", targetType: "video", targetId: v.id, businessId: v.businessId, metadata: { fields: Object.keys(body) } });
    return { video: { id: updated!.id, status: updated!.status, moderationStatus: updated!.moderationStatus, moderationReason: updated!.moderationReason } };
  });

  app.delete("/videos/:id", { schema: { tags: ["videos"], params: idParam } }, async (req, reply) => {
    const v = await loadEditable(db, req, req.params.id);
    await db.update(videos).set({ status: "deleted" }).where(eq(videos.id, v.id));
    await audit(db, req, { action: "video.deleted", targetType: "video", targetId: v.id, businessId: v.businessId });
    return reply.status(204).send();
  });

  // ── Public business video grid ──
  app.get("/businesses/:id/videos", { schema: { tags: ["videos"], params: idParam, querystring: pageQuery } }, async (req) => {
    const viewer = req.user;
    const c = decodeCursor<{ t: string; id: string }>(req.query.cursor);
    const rows = await videoSelect(db)
      .where(and(
        eq(videos.businessId, req.params.id),
        publicEligibility(viewer, viewer?.country ?? null),
        c ? or(lt(videos.publishedAt, new Date(c.t)), and(eq(videos.publishedAt, new Date(c.t)), lt(videos.id, c.id))) : undefined,
      ))
      .orderBy(desc(videos.publishedAt), desc(videos.id))
      .limit(req.query.limit + 1);
    const page = rows.slice(0, req.query.limit);
    const last = page.at(-1);
    return {
      data: await hydrate(db, viewer, page),
      nextCursor: rows.length > req.query.limit && last ? encodeCursor({ t: last.v.publishedAt!.toISOString(), id: last.v.id }) : null,
    };
  });

  // ── Studio content library (all statuses, with 28-day metrics) ──
  app.get("/businesses/:id/content", { schema: { tags: ["videos"], params: idParam } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    if (!access.permissions.has("content.manage") && !access.permissions.has("content.publish") && !access.permissions.has("analytics.view")) throw forbidden();
    const rows = await videoSelect(db)
      .where(and(eq(videos.businessId, access.businessId), inArray(videos.status, ["draft", "published", "archived"])))
      .orderBy(desc(videos.createdAt))
      .limit(200);
    const ids = rows.map((r) => r.v.id);
    const since = new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10);
    const metrics = ids.length
      ? await db.select({
          videoId: videoMetricsDaily.videoId,
          views: sql<number>`sum(${videoMetricsDaily.views})::int`,
          watchMs: sql<number>`sum(${videoMetricsDaily.watchMs})::bigint`,
          completions: sql<number>`sum(${videoMetricsDaily.completions})::int`,
        }).from(videoMetricsDaily).where(and(inArray(videoMetricsDaily.videoId, ids), gte(videoMetricsDaily.day, since))).groupBy(videoMetricsDaily.videoId)
      : [];
    const dtos = await hydrate(db, req.user, rows);
    return {
      data: dtos.map((d, i) => {
        const m = metrics.find((x) => x.videoId === d.id);
        const r = rows[i]!;
        return {
          ...d,
          moderationStatus: r.v.moderationStatus,
          moderationReason: r.v.moderationReason,
          createdAt: r.v.createdAt,
          last28d: { views: m?.views ?? 0, watchMs: Number(m?.watchMs ?? 0), completions: m?.completions ?? 0 },
        };
      }),
      permissions: { canManage: access.permissions.has("content.manage"), canPublish: access.permissions.has("content.publish") },
    };
  });

  // ── My personal (non-business) videos ──
  app.get("/me/videos", { schema: { tags: ["videos"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await videoSelect(db)
      .where(and(eq(videos.ownerUserId, user.id), sql`${videos.businessId} is null`, inArray(videos.status, ["draft", "published", "archived"])))
      .orderBy(desc(videos.createdAt)).limit(100);
    return { data: (await hydrate(db, user, rows)).map((d, i) => ({ ...d, moderationStatus: rows[i]!.v.moderationStatus })) };
  });

};
