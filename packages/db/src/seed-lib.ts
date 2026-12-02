/**
 * Building blocks shared by the base demo seed (seed.ts) and the extra demo batch (seed-more.ts):
 * inserting accounts, businesses and published clip videos with consistent engagement counts.
 */
import { extractHashtags } from "@vybe/domain";
import { eq } from "drizzle-orm";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./client";
import {
  auditLogs, businesses, businessMembers, categories, comments, consents, mediaAssets, userProfiles, users, videoLikes, videoMetricsDaily, videos,
  videoSaves,
} from "./schema";
import type { SeedClip } from "./seed-clips";

/** Shared by every demo account (local development only; never use in a deployed environment). */
export const DEMO_PASSWORD = "VybeDemo2026!";

/** Where the committed demo clips and images live. */
export const SEED_MEDIA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../seed-media");

/** Deterministic pseudo-random so seeds are reproducible. */
export function rng(seedValue: number) {
  let s = seedValue >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const SEED_COMMENTS = [
  "This looks incredible, saving for the weekend!",
  "Where can I find this? Do you ship to my country?",
  "The colours in this one are so good.",
  "Tried it last week, can confirm it's worth it.",
  "More of these please!",
  "Honest review appreciated. Thank you!",
  "How long did this take you?",
  "Just followed. Can't wait for the next one.",
];

export interface SeedUser {
  key: string;
  email: string;
  handle: string;
  displayName: string;
  birthDate: string;
  country: string;
  bio: string;
  interests: string[];
  platformRole?: "user" | "moderator" | "admin";
  accountType?: "personal" | "business";
}

export interface SeedBusiness {
  owner: string;
  slug: string;
  name: string;
  category: string;
  country: string;
  tagline: string;
  description: string;
  websiteUrl: string;
  verification: "verified" | "pending" | "unverified";
  members: { user: string; role: "admin" | "content_editor" | "analyst" }[];
}

const TIME_ZONES: Record<string, string> = {
  AE: "Asia/Dubai", US: "America/New_York", GB: "Europe/London", PK: "Asia/Karachi", DE: "Europe/Berlin", IN: "Asia/Kolkata", BR: "America/Sao_Paulo",
};

/** Inserts verified accounts with a profile and terms/privacy consent. Returns key → user id. */
export async function insertSeedUsers(db: Db, list: SeedUser[], passwordHash: string, createdAt?: Date): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const u of list) {
    const [row] = await db
      .insert(users)
      .values({
        email: u.email, passwordHash, birthDate: u.birthDate, country: u.country,
        platformRole: u.platformRole ?? "user", accountType: u.accountType ?? "personal", emailVerifiedAt: createdAt ?? new Date(),
        ...(createdAt ? { createdAt } : {}),
      })
      .returning({ id: users.id });
    ids.set(u.key, row!.id);
    await db.insert(userProfiles).values({ userId: row!.id, handle: u.handle, displayName: u.displayName, bio: u.bio || null, interests: u.interests });
    await db.insert(consents).values([
      { userId: row!.id, kind: "terms", granted: true, documentVersion: "2026-11" },
      { userId: row!.id, kind: "privacy", granted: true, documentVersion: "2026-11" },
    ]);
  }
  return ids;
}

/** Inserts businesses with their owner and team members. */
export async function insertSeedBusinesses(db: Db, list: SeedBusiness[], userIds: Map<string, string>): Promise<void> {
  const cats = await db.select().from(categories);
  for (const b of list) {
    const ownerId = userIds.get(b.owner)!;
    const [biz] = await db
      .insert(businesses)
      .values({
        ownerUserId: ownerId, name: b.name, slug: b.slug, tagline: b.tagline, description: b.description,
        categoryId: cats.find((c) => c.slug === b.category)?.id, country: b.country, websiteUrl: b.websiteUrl,
        verificationStatus: b.verification, timeZone: TIME_ZONES[b.country] ?? "UTC",
      })
      .returning({ id: businesses.id });
    await db.insert(businessMembers).values({ businessId: biz!.id, userId: ownerId, role: "owner", acceptedAt: new Date() });
    for (const m of b.members) {
      await db.insert(businessMembers).values({
        businessId: biz!.id, userId: userIds.get(m.user)!, role: m.role, invitedBy: ownerId, acceptedAt: new Date(),
      });
    }
    await db.insert(auditLogs).values({ actorId: ownerId, businessId: biz!.id, action: "business.created", targetType: "business", targetId: biz!.id, metadata: { source: "seed" } });
  }
}

export interface ClipContext {
  userIds: Map<string, string>;
  /** Accounts that like, save and comment on the clip. */
  engagers: string[];
  mediaRoot: string;
  rand: () => number;
  now: Date;
}

/**
 * Publishes one demo clip: copies the mp4 (and poster) into media storage, creates the video, and adds likes, saves and
 * comments from real seed accounts plus daily view metrics, keeping the video's counters equal to the rows.
 * Returns the video id, or null when the clip's owner or file is missing.
 */
export async function insertClipVideo(db: Db, clip: SeedClip, ctx: ClipContext): Promise<string | null> {
  const ownerId = ctx.userIds.get(clip.owner);
  if (!ownerId) return null;
  const videoFile = join(SEED_MEDIA_DIR, `${clip.file}.mp4`);
  const posterFile = join(SEED_MEDIA_DIR, `${clip.file}.jpg`);
  if (!existsSync(videoFile)) return null;
  const [biz] = clip.business ? await db.select().from(businesses).where(eq(businesses.slug, clip.business)) : [];
  const [owner] = await db.select({ country: users.country }).from(users).where(eq(users.id, ownerId));
  const { rand } = ctx;
  mkdirSync(join(ctx.mediaRoot, "seed"), { recursive: true });

  copyFileSync(videoFile, join(ctx.mediaRoot, "seed", `${clip.file}.mp4`));
  let posterId: string | null = null;
  if (existsSync(posterFile)) {
    copyFileSync(posterFile, join(ctx.mediaRoot, "seed", `${clip.file}.jpg`));
    const [poster] = await db.insert(mediaAssets).values({
      ownerUserId: ownerId, businessId: biz?.id ?? null, kind: "image", status: "ready", mimeType: "image/jpeg",
      declaredBytes: statSync(posterFile).size, byteSize: statSync(posterFile).size, provider: "local-disk",
      storageKey: `seed/${clip.file}.jpg`, width: 540, height: 960,
    }).returning({ id: mediaAssets.id });
    posterId = poster!.id;
  }
  const size = statSync(videoFile).size;
  const [asset] = await db.insert(mediaAssets).values({
    ownerUserId: ownerId, businessId: biz?.id ?? null, kind: "video", status: "ready", mimeType: "video/mp4",
    declaredBytes: size, byteSize: size, provider: "local-disk", storageKey: `seed/${clip.file}.mp4`,
    width: 540, height: 960, durationMs: clip.seconds * 1000, posterAssetId: posterId,
  }).returning({ id: mediaAssets.id });

  const publishedAt = new Date(ctx.now.getTime() - clip.ageHours * 3_600_000);
  const [video] = await db.insert(videos).values({
    ownerUserId: ownerId, businessId: biz?.id ?? null, mediaAssetId: asset!.id, caption: clip.caption,
    hashtags: extractHashtags(clip.caption), visibility: "public", status: "published", moderationStatus: "approved",
    isSponsored: clip.sponsored ?? false, country: biz?.country ?? owner?.country ?? "US", publishedAt, createdAt: publishedAt,
  }).returning({ id: videos.id });
  const vid = video!.id;

  // Engagement from real seed accounts (counts stay consistent with rows).
  let likes = 0, saves = 0, commentsN = 0;
  for (const uid of ctx.engagers) {
    if (uid === ownerId) continue;
    if (rand() < 0.6) { await db.insert(videoLikes).values({ userId: uid, videoId: vid, createdAt: publishedAt }); likes++; }
    if (rand() < 0.25) { await db.insert(videoSaves).values({ userId: uid, videoId: vid, createdAt: publishedAt }); saves++; }
    if (rand() < 0.22) {
      await db.insert(comments).values({ videoId: vid, userId: uid, body: SEED_COMMENTS[Math.floor(rand() * SEED_COMMENTS.length)]!, createdAt: new Date(publishedAt.getTime() + rand() * 3_600_000 * Math.max(1, clip.ageHours - 1)) });
      commentsN++;
    }
  }

  // Synthetic anonymous view metrics per day since publishing (labelled as seed data in docs).
  let views = 0;
  const days = Math.max(1, Math.ceil(clip.ageHours / 24));
  for (let d = 0; d < days; d++) {
    const dayViews = Math.round(40 + rand() * 260 * (1 / (d + 1)));
    views += dayViews;
    const day = new Date(ctx.now.getTime() - d * 86_400_000).toISOString().slice(0, 10);
    await db.insert(videoMetricsDaily).values({
      videoId: vid, day, views: dayViews, uniqueViewers: Math.round(dayViews * 0.82), watchMs: Math.round(dayViews * (4200 + rand() * 2500)),
      completions: Math.round(dayViews * (0.35 + rand() * 0.3)), likes: d === 0 ? likes : 0, saves: d === 0 ? saves : 0, comments: d === 0 ? commentsN : 0,
    });
  }
  await db.update(videos).set({ likeCount: likes, saveCount: saves, commentCount: commentsN, viewCount: views }).where(eq(videos.id, vid));
  return vid;
}
