/**
 * Sounds: every public video's audio can be reused ("Use this sound"). A sound is identified by its original video;
 * this lists the videos made with it, most liked first.
 */
import { videos } from "@vybe/db";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { notFound } from "../lib/errors";
import type { ModulePlugin } from "./types";
import { hydrate, publicEligibility, videoSelect } from "./videos/query";

export const soundRoutes: ModulePlugin = async (app, { db }) => {
  app.get("/sounds/:videoId", { schema: { tags: ["sounds"], params: z.object({ videoId: z.string().uuid() }) } }, async (req) => {
    const viewer = req.user;
    const eligible = publicEligibility(viewer, viewer?.country ?? null);
    const [src] = await videoSelect(db).where(and(eq(videos.id, req.params.videoId), eligible)).limit(1);
    if (!src || src.v.visibility !== "public") throw notFound("Sound");
    const rootId = src.v.soundVideoId ?? src.v.id;
    const [root] = rootId === src.v.id ? [src] : await videoSelect(db).where(and(eq(videos.id, rootId), eligible)).limit(1);
    if (!root) throw notFound("Sound");
    const usedBy = or(eq(videos.soundVideoId, root.v.id), eq(videos.id, root.v.id));
    const [rows, [count]] = await Promise.all([
      videoSelect(db).where(and(usedBy, eligible)).orderBy(desc(videos.likeCount), desc(videos.publishedAt)).limit(30),
      db.select({ n: sql<number>`count(*)::int` }).from(videos).where(and(eq(videos.soundVideoId, root.v.id), eq(videos.status, "published"))),
    ]);
    const [original] = await hydrate(db, viewer, [root]);
    return { sound: { videoId: root.v.id, by: original!.sound.by, title: "Original sound", uses: count?.n ?? 0, original }, videos: await hydrate(db, viewer, rows) };
  });
};
