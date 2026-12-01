import {
  businessFollows, businesses, categories, competitionEntries, competitions, mediaAssets, userProfiles, users, videoLikes, videoSaves, videos, type Db,
} from "@vybe/db";
import { VOTE_METHODS, type JudgingMethod } from "@vybe/domain";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SessionUser } from "../../lib/session";

export const posterAssets = alias(mediaAssets, "poster_assets");

/** Base SELECT for any video card: media, poster, creator, business, category. */
export function videoSelect(db: Db) {
  return db
    .select({
      v: videos,
      media: { id: mediaAssets.id, width: mediaAssets.width, height: mediaAssets.height, durationMs: mediaAssets.durationMs, posterAssetId: mediaAssets.posterAssetId, mimeType: mediaAssets.mimeType },
      creator: { handle: userProfiles.handle, displayName: userProfiles.displayName, avatarUrl: userProfiles.avatarUrl },
      business: {
        id: businesses.id, name: businesses.name, slug: businesses.slug, logoUrl: businesses.logoUrl,
        verificationStatus: businesses.verificationStatus, country: businesses.country,
      },
      categorySlug: categories.slug,
    })
    .from(videos)
    .innerJoin(mediaAssets, eq(mediaAssets.id, videos.mediaAssetId))
    .innerJoin(users, eq(users.id, videos.ownerUserId))
    .innerJoin(userProfiles, eq(userProfiles.userId, videos.ownerUserId))
    .leftJoin(businesses, eq(businesses.id, videos.businessId))
    .leftJoin(categories, eq(categories.id, businesses.categoryId));
}

export type VideoRow = Awaited<ReturnType<ReturnType<typeof videoSelect>["execute"]>>[number];

/**
 * Server-side eligibility for showing a video to `viewer` in public surfaces (feed, search, profiles).
 * Published + approved by moderation, owner and business in good standing, regional availability,
 * and visibility (public, or followers-only when the viewer follows the business).
 */
export function publicEligibility(viewer: SessionUser | null, viewerCountry: string | null): SQL {
  const conds: (SQL | undefined)[] = [
    eq(videos.status, "published"),
    eq(videos.moderationStatus, "approved"),
    eq(users.status, "active"),
    or(isNull(videos.businessId), eq(businesses.status, "active")),
    eq(mediaAssets.status, "ready"),
    viewerCountry
      ? or(isNull(videos.allowedCountries), sql`${viewerCountry} = ANY(${videos.allowedCountries})`)
      : isNull(videos.allowedCountries),
  ];
  const visibility = viewer
    ? or(
        eq(videos.visibility, "public"),
        and(
          eq(videos.visibility, "followers"),
          sql`exists (select 1 from ${businessFollows} bf where bf.business_id = ${videos.businessId} and bf.user_id = ${viewer.id})`,
        ),
      )
    : eq(videos.visibility, "public");
  conds.push(visibility);
  return and(...conds)!;
}

export { mediaUrl } from "../../lib/media-url";
import { mediaUrl } from "../../lib/media-url";
import { taggedProducts } from "../catalog/service";

export interface ViewerState {
  liked: Set<string>;
  saved: Set<string>;
  followedBusinesses: Set<string>;
}

export async function loadViewerState(db: Db, viewer: SessionUser | null, rows: VideoRow[]): Promise<ViewerState> {
  const state: ViewerState = { liked: new Set(), saved: new Set(), followedBusinesses: new Set() };
  if (!viewer || rows.length === 0) return state;
  const ids = rows.map((r) => r.v.id);
  const bizIds = [...new Set(rows.map((r) => r.business?.id).filter((x): x is string => !!x))];
  const [likes, saves, follows] = await Promise.all([
    db.select({ id: videoLikes.videoId }).from(videoLikes).where(and(eq(videoLikes.userId, viewer.id), inArray(videoLikes.videoId, ids))),
    db.select({ id: videoSaves.videoId }).from(videoSaves).where(and(eq(videoSaves.userId, viewer.id), inArray(videoSaves.videoId, ids))),
    bizIds.length
      ? db.select({ id: businessFollows.businessId }).from(businessFollows).where(and(eq(businessFollows.userId, viewer.id), inArray(businessFollows.businessId, bizIds)))
      : Promise.resolve([]),
  ]);
  likes.forEach((l) => state.liked.add(l.id));
  saves.forEach((s) => state.saved.add(s.id));
  follows.forEach((f) => state.followedBusinesses.add(f.id));
  return state;
}

export function toVideoDto(r: VideoRow, state: ViewerState, viewer: SessionUser | null) {
  const v = r.v;
  return {
    id: v.id,
    caption: v.caption,
    altText: v.altText,
    hashtags: v.hashtags,
    visibility: v.visibility,
    status: v.status,
    isSponsored: v.isSponsored,
    country: v.country,
    publishedAt: v.publishedAt,
    playbackUrl: mediaUrl(r.media.id),
    posterUrl: r.media.posterAssetId ? mediaUrl(r.media.posterAssetId) : null,
    mimeType: r.media.mimeType,
    width: r.media.width,
    height: r.media.height,
    durationMs: r.media.durationMs,
    counts: { likes: v.likeCount, comments: v.commentCount, saves: v.saveCount, shares: v.shareCount, views: v.viewCount },
    creator: r.creator,
    business: r.business?.id ? { ...r.business, category: r.categorySlug } : null,
    viewer: {
      liked: state.liked.has(v.id),
      saved: state.saved.has(v.id),
      followingBusiness: r.business?.id ? state.followedBusinesses.has(r.business.id) : false,
      isOwner: viewer?.id === v.ownerUserId,
    },
  };
}

export type VideoDto = ReturnType<typeof toVideoDto>;

/** Public competition statuses in which an accepted entry is shown as one. */
const ENTRY_VISIBLE_STATUSES = ["active", "submission_closed", "judging", "finalized"] as const;

export interface EntryCompetition {
  id: string; title: string; status: (typeof ENTRY_VISIBLE_STATUSES)[number]; endAt: Date | null; business: { name: string; slug: string };
  /** The accepted entry, and whether people can vote for it right now (public-vote or hybrid competitions that are still open). */
  entryId: string; votingOpen: boolean;
}

/** For each video that is an accepted entry in a public competition, the competition it was entered in. */
async function entryCompetitions(db: Db, videoIds: string[]) {
  const out = new Map<string, EntryCompetition>();
  if (videoIds.length === 0) return out;
  const rows = await db
    .select({ videoId: competitionEntries.videoId, entryId: competitionEntries.id, id: competitions.id, title: competitions.title, status: competitions.status, endAt: competitions.endAt, judgingMethod: competitions.judgingMethod, businessName: businesses.name, businessSlug: businesses.slug })
    .from(competitionEntries)
    .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
    .innerJoin(businesses, eq(businesses.id, competitions.businessId))
    .where(and(inArray(competitionEntries.videoId, videoIds), eq(competitionEntries.status, "accepted"), inArray(competitions.status, [...ENTRY_VISIBLE_STATUSES])))
    .orderBy(competitions.endAt);
  for (const r of rows) {
    // A video can only be entered once per competition; if it's in several, prefer one that's still running.
    const prev = out.get(r.videoId);
    if (prev && prev.status !== "finalized") continue;
    out.set(r.videoId, {
      id: r.id, title: r.title, status: r.status as EntryCompetition["status"], endAt: r.endAt, business: { name: r.businessName, slug: r.businessSlug },
      entryId: r.entryId, votingOpen: r.status === "active" && VOTE_METHODS.includes(r.judgingMethod as JudgingMethod),
    });
  }
  return out;
}

export interface VideoSound { videoId: string; by: string; title: string }

/** The sound each video uses: its own ("Original sound") or the original it reused. */
async function soundsFor(db: Db, rows: VideoRow[]) {
  const out = new Map<string, VideoSound>();
  const reused = [...new Set(rows.map((r) => r.v.soundVideoId).filter((x): x is string => !!x))];
  const sources = reused.length
    ? await db.select({ id: videos.id, business: businesses.name, creator: userProfiles.displayName }).from(videos)
      .innerJoin(userProfiles, eq(userProfiles.userId, videos.ownerUserId)).leftJoin(businesses, eq(businesses.id, videos.businessId))
      .where(inArray(videos.id, reused))
    : [];
  for (const r of rows) {
    const src = r.v.soundVideoId ? sources.find((s) => s.id === r.v.soundVideoId) : null;
    if (r.v.soundVideoId && src) out.set(r.v.id, { videoId: src.id, by: src.business ?? src.creator, title: "Original sound" });
    else out.set(r.v.id, { videoId: r.v.id, by: r.business?.name ?? r.creator.displayName, title: "Original sound" });
  }
  return out;
}

export async function hydrate(db: Db, viewer: SessionUser | null, rows: VideoRow[]) {
  const [state, tags, entries, sounds] = await Promise.all([
    loadViewerState(db, viewer, rows),
    taggedProducts(db, rows.filter((r) => r.v.businessId).map((r) => r.v.id), viewer?.country ?? null),
    entryCompetitions(db, rows.map((r) => r.v.id)),
    soundsFor(db, rows),
  ]);
  return rows.map((r) => ({ ...toVideoDto(r, state, viewer), products: tags.get(r.v.id) ?? [], competition: entries.get(r.v.id) ?? null, sound: sounds.get(r.v.id)! }));
}

// Opaque cursors
export function encodeCursor(obj: unknown) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}
export function decodeCursor<T>(c: string | undefined): T | null {
  if (!c) return null;
  try {
    return JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}
