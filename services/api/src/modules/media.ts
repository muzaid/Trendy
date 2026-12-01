import { assuranceEvidence, businessVerifications, businesses, businessMembers, supportCaseEvents, supportCases, competitions, fulfillmentCases, fulfillmentEvents, mediaAssets, productImages, products, stories, videos, type MediaAsset } from "@vybe/db";
import { ALL_MEDIA_MIME, DomainError, ErrorCode, MEDIA_LIMITS, mimeCompatible, sniffMime, uploadSessionSchema } from "@vybe/domain";
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { z } from "zod";
import { audit } from "../lib/audit";
import { forbidden, invalid, notFound } from "../lib/errors";
import { requireBusinessAccess, requireUser, type AnyRequest, type SessionUser } from "../lib/session";
import { PayloadTooLargeError } from "../media/storage";
import type { AppServices, ModulePlugin } from "./types";
import { publicEligibility, videoSelect } from "./videos/query";

const idParam = z.object({ id: z.string().uuid() });
const EXT: Record<string, string> = {
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

function storageKey(id: string, mime: string, suffix = "") {
  const d = new Date();
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${id}${suffix}.${EXT[mime] ?? "bin"}`;
}

export function assetDto(a: MediaAsset) {
  return {
    id: a.id, kind: a.kind, status: a.status, mimeType: a.mimeType, byteSize: a.byteSize, width: a.width, height: a.height,
    durationMs: a.durationMs, posterUrl: a.posterAssetId ? `/api/v1/media/${a.posterAssetId}/file` : null,
    fileUrl: a.status === "ready" ? `/api/v1/media/${a.id}/file` : null, failureReason: a.failureReason,
  };
}

/** Can `viewer` read this asset's bytes? Owners and business members always; others only if it backs an eligible public video. */
async function canRead(db: ModuleDeps["db"], asset: MediaAsset, viewer: SessionUser | null): Promise<boolean> {
  if (asset.status !== "ready") return false;
  if (viewer && asset.ownerUserId === viewer.id) return true;
  if (viewer && asset.businessId) {
    const [m] = await db.select({ id: businessMembers.id }).from(businessMembers)
      .where(and(eq(businessMembers.businessId, asset.businessId), eq(businessMembers.userId, viewer.id), eq(businessMembers.status, "active"))).limit(1);
    if (m) return true;
  }
  const [hit] = await videoSelect(db)
    .where(and(or(eq(mediaAssets.id, asset.id), eq(mediaAssets.posterAssetId, asset.id)), publicEligibility(viewer, viewer?.country ?? null)))
    .limit(1);
  if (hit) return true;
  // Prize-assurance evidence: visible to platform staff (the business team is covered above).
  if (viewer && (viewer.platformRole === "moderator" || viewer.platformRole === "admin")) {
    const [ev] = await db.select({ id: assuranceEvidence.id }).from(assuranceEvidence).where(eq(assuranceEvidence.mediaAssetId, asset.id)).limit(1);
    if (ev) return true;
  }
  // Fulfilment evidence (delivery proof, dispute photos): only the case's winner, the sponsor team and staff.
  if (viewer && asset.kind === "image") {
    const [ev] = await db.select({ businessId: fulfillmentCases.businessId, winner: fulfillmentCases.winnerUserId }).from(fulfillmentEvents)
      .innerJoin(fulfillmentCases, eq(fulfillmentCases.id, fulfillmentEvents.caseId)).where(eq(fulfillmentEvents.evidenceAssetId, asset.id)).limit(1);
    if (ev) {
      if (ev.winner === viewer.id || viewer.platformRole === "moderator" || viewer.platformRole === "admin") return true;
      const [m] = await db.select({ id: businessMembers.id }).from(businessMembers)
        .where(and(eq(businessMembers.businessId, ev.businessId), eq(businessMembers.userId, viewer.id), eq(businessMembers.status, "active"))).limit(1);
      if (m) return true;
    }
  }
  const isStaff = !!viewer && (viewer.platformRole === "moderator" || viewer.platformRole === "admin");
  // Verification documents: the business team (covered above) and staff reviewing them.
  if (isStaff && asset.kind === "image") {
    const [doc] = await db.select({ id: businessVerifications.id }).from(businessVerifications).where(sql`${asset.id} = any(${businessVerifications.documentAssetIds})`).limit(1);
    if (doc) return true;
  }
  // Support case evidence: the person who opened the case, the responsible business's team, and staff.
  if (viewer && asset.kind === "image") {
    const [ev] = await db.select({ businessId: supportCases.businessId, responsibility: supportCases.responsibility, openedBy: supportCases.openedBy })
      .from(supportCaseEvents).innerJoin(supportCases, eq(supportCases.id, supportCaseEvents.caseId))
      .where(and(eq(supportCaseEvents.evidenceAssetId, asset.id), eq(supportCaseEvents.internal, false))).limit(1);
    if (ev) {
      if (ev.openedBy === viewer.id || isStaff) return true;
      if (ev.businessId && ev.responsibility === "business") {
        const [m] = await db.select({ id: businessMembers.id }).from(businessMembers)
          .where(and(eq(businessMembers.businessId, ev.businessId), eq(businessMembers.userId, viewer.id), eq(businessMembers.status, "active"))).limit(1);
        if (m) return true;
      }
    }
  }
  // Media (and its poster) of a live story is public while the story is: active, not expired, business active.
  {
    const [live] = await db.select({ id: stories.id }).from(stories)
      .innerJoin(businesses, eq(businesses.id, stories.businessId))
      .innerJoin(mediaAssets, eq(mediaAssets.id, stories.mediaAssetId))
      .where(and(or(eq(stories.mediaAssetId, asset.id), eq(mediaAssets.posterAssetId, asset.id)), eq(stories.status, "active"), gt(stories.expiresAt, new Date()), eq(businesses.status, "active")))
      .limit(1);
    if (live) return true;
  }
  // Covers of published competitions are public.
  if (asset.kind === "image") {
    const [cover] = await db.select({ id: competitions.id }).from(competitions)
      .where(and(eq(competitions.coverAssetId, asset.id), inArray(competitions.status, ["scheduled", "active", "submission_closed", "judging", "finalized", "cancelled"]))).limit(1);
    if (cover) return true;
  }
  // Images of live, approved products are public.
  if (asset.kind === "image") {
    const [img] = await db.select({ id: productImages.productId }).from(productImages)
      .innerJoin(products, eq(products.id, productImages.productId))
      .innerJoin(businesses, eq(businesses.id, products.businessId))
      .where(and(eq(productImages.mediaAssetId, asset.id), eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active")))
      .limit(1);
    if (img) return true;
  }
  return false;
}

type ModuleDeps = { db: Parameters<ModulePlugin>[1]["db"] };

/** Post-upload processing. Runs inline in development; becomes a queued job with the production video provider. */
async function processVideo(db: ModuleDeps["db"], services: AppServices, asset: MediaAsset, key: string) {
  const path = services.storage.localPath(key);
  if (!path || !services.processor.available) {
    await db.update(mediaAssets).set({ status: "ready" }).where(eq(mediaAssets.id, asset.id));
    return;
  }
  const info = await services.processor.probe(path);
  const fail = async (reason: string) => {
    await db.update(mediaAssets).set({ status: "failed", failureReason: reason }).where(eq(mediaAssets.id, asset.id));
    await services.storage.remove(key);
    throw invalid(reason);
  };
  if (!info.hasVideo) return fail("This file doesn't contain a playable video track.");
  const lim = MEDIA_LIMITS.video;
  if (info.durationMs !== null && info.durationMs > lim.maxDurationMs) return fail(`Videos can be up to ${lim.maxDurationMs / 60000} minutes long.`);
  if (info.durationMs !== null && info.durationMs < lim.minDurationMs) return fail("Videos must be at least 1 second long.");

  let posterAssetId: string | null = null;
  const tmp = join(tmpdir(), `vybe-poster-${asset.id}.jpg`);
  if (await services.processor.poster(path, tmp)) {
    const [poster] = await db.insert(mediaAssets).values({
      ownerUserId: asset.ownerUserId, businessId: asset.businessId, kind: "image", status: "processing", mimeType: "image/jpeg",
      declaredBytes: 0, provider: services.storage.name,
    }).returning();
    const pkey = storageKey(poster!.id, "image/jpeg");
    const buf = await readFile(tmp);
    const put = await services.storage.put(pkey, Readable.from(buf), MEDIA_LIMITS.image.maxBytes);
    await db.update(mediaAssets).set({ status: "ready", storageKey: pkey, byteSize: put.bytes, checksum: put.sha256, width: info.width, height: info.height }).where(eq(mediaAssets.id, poster!.id));
    posterAssetId = poster!.id;
    await rm(tmp, { force: true });
  }
  await db.update(mediaAssets)
    .set({ status: "ready", durationMs: info.durationMs, width: info.width, height: info.height, posterAssetId })
    .where(eq(mediaAssets.id, asset.id));
}

export const mediaRoutes: ModulePlugin = async (app, { db, services }) => {
  // Raw streaming body for media uploads (no buffering in memory, size enforced while streaming).
  app.addContentTypeParser([...ALL_MEDIA_MIME], (_req, payload, done) => done(null, payload));

  app.post("/media/upload-sessions", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["media"], body: uploadSessionSchema } }, async (req, reply) => {
    const user = requireUser(req);
    const { kind, mimeType, byteSize, businessId } = req.body;
    const limits = MEDIA_LIMITS[kind];
    if (!(limits.mimeTypes as readonly string[]).includes(mimeType)) throw invalid(`That file type isn't supported for ${kind}s.`);
    if (byteSize > limits.maxBytes) throw invalid(`Files can be up to ${Math.round(limits.maxBytes / 1024 / 1024)} MB.`);
    if (businessId) await requireBusinessAccess(db, req, businessId, "content.publish");
    const [asset] = await db.insert(mediaAssets).values({
      ownerUserId: user.id, businessId: businessId ?? null, kind, mimeType, declaredBytes: byteSize, provider: services.storage.name,
    }).returning();
    return reply.status(201).send({
      asset: assetDto(asset!),
      upload: { method: "PUT", url: `/api/v1/media/uploads/${asset!.id}`, headers: { "content-type": mimeType }, maxBytes: limits.maxBytes },
    });
  });

  app.put("/media/uploads/:id", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["media"], params: idParam } }, async (req, reply) => {
    const user = requireUser(req);
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.params.id)).limit(1);
    if (!asset || asset.ownerUserId !== user.id) throw notFound("Upload session");
    if (asset.status !== "pending_upload") throw new DomainError(ErrorCode.CONFLICT, "This upload has already been received.");
    const contentType = String(req.headers["content-type"] ?? "").split(";")[0]!.trim();
    if (contentType !== asset.mimeType) throw invalid("Content-Type must match the upload session.");
    if (!(req.body instanceof Readable)) throw invalid("Expected a file body.");

    const key = storageKey(asset.id, asset.mimeType);
    let put;
    try {
      put = await services.storage.put(key, req.body, MEDIA_LIMITS[asset.kind].maxBytes);
    } catch (e) {
      if (e instanceof PayloadTooLargeError) {
        await db.update(mediaAssets).set({ status: "failed", failureReason: "File too large" }).where(eq(mediaAssets.id, asset.id));
        throw invalid(`Files can be up to ${Math.round(MEDIA_LIMITS[asset.kind].maxBytes / 1024 / 1024)} MB.`);
      }
      throw e;
    }
    const sniffed = sniffMime(put.head);
    if (!sniffed || !mimeCompatible(asset.mimeType, sniffed)) {
      await services.storage.remove(key);
      await db.update(mediaAssets).set({ status: "failed", failureReason: "File contents do not match its type" }).where(eq(mediaAssets.id, asset.id));
      throw new DomainError(ErrorCode.VALIDATION, "This file isn't a valid video or image of the declared type.");
    }
    await db.update(mediaAssets).set({ status: "processing", storageKey: key, byteSize: put.bytes, checksum: put.sha256 }).where(eq(mediaAssets.id, asset.id));
    if (asset.kind === "video") await processVideo(db, services, asset, key);
    else await db.update(mediaAssets).set({ status: "ready" }).where(eq(mediaAssets.id, asset.id));

    await audit(db, req, { action: "media.uploaded", targetType: "media_asset", targetId: asset.id, businessId: asset.businessId, metadata: { kind: asset.kind, bytes: put.bytes } });
    const [fresh] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, asset.id));
    return reply.status(200).send({ asset: assetDto(fresh!) });
  });

  app.get("/media/:id", { schema: { tags: ["media"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.params.id)).limit(1);
    if (!asset || asset.ownerUserId !== user.id) throw notFound("Media");
    return { asset: assetDto(asset) };
  });

  app.get("/media/:id/file", { config: { rateLimit: false }, schema: { tags: ["media"], params: idParam } }, async (req, reply) => {
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.params.id)).limit(1);
    if (!asset || !asset.storageKey || !(await canRead(db, asset, req.user))) throw notFound("Media");
    const total = await services.storage.size(asset.storageKey);
    reply.header("accept-ranges", "bytes").header("content-type", asset.mimeType).header("cache-control", "private, max-age=3600")
      .header("content-disposition", "inline");
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : total - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : total - 1;
      start = Math.max(0, start);
      end = Math.min(end, total - 1);
      if (start > end || start >= total) {
        return reply.status(416).header("content-range", `bytes */${total}`).send();
      }
      reply.status(206).header("content-range", `bytes ${start}-${end}/${total}`).header("content-length", end - start + 1);
      return reply.send(services.storage.read(asset.storageKey, { start, end }));
    }
    reply.header("content-length", total);
    return reply.send(services.storage.read(asset.storageKey));
  });

  // Owners can discard an unused upload.
  app.delete("/media/:id", { schema: { tags: ["media"], params: idParam } }, async (req, reply) => {
    const user = requireUser(req);
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, req.params.id)).limit(1);
    if (!asset || asset.ownerUserId !== user.id) throw notFound("Media");
    const [used] = await db.select({ id: videos.id }).from(videos).where(eq(videos.mediaAssetId, asset.id)).limit(1);
    if (used) throw forbidden("This media is attached to a video. Delete the video instead.");
    if (asset.storageKey) await services.storage.remove(asset.storageKey);
    await db.update(mediaAssets).set({ status: "deleted" }).where(eq(mediaAssets.id, asset.id));
    return reply.status(204).send();
  });
};
