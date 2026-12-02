import { z } from "zod";
import { COUNTRY_CODES } from "./countries";

// ───────────────────────────── Media limits ─────────────────────────────

export const MEDIA_LIMITS = {
  video: {
    maxBytes: 100 * 1024 * 1024,
    maxDurationMs: 3 * 60 * 1000,
    minDurationMs: 1000,
    mimeTypes: ["video/mp4", "video/webm", "video/quicktime"] as const,
  },
  image: {
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: ["image/jpeg", "image/png", "image/webp"] as const,
  },
} as const;

export type MediaKind = keyof typeof MEDIA_LIMITS;
export const ALL_MEDIA_MIME = [...MEDIA_LIMITS.video.mimeTypes, ...MEDIA_LIMITS.image.mimeTypes] as const;

/**
 * Identify a file by its leading bytes (never trust the declared Content-Type alone).
 * Returns the canonical MIME type or null when unrecognised.
 */
export function sniffMime(head: Uint8Array): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => head[i + k] === b);
  if (head.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70)) {
    // ISO BMFF "ftyp" box; brand "qt  " is QuickTime, everything else treated as MP4.
    return at(8, 0x71, 0x74, 0x20, 0x20) ? "video/quicktime" : "video/mp4";
  }
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** MP4 and QuickTime containers are interchangeable for our purposes. */
export function mimeCompatible(declared: string, sniffed: string): boolean {
  const family = (m: string) => (m === "video/quicktime" ? "video/mp4" : m);
  return family(declared) === family(sniffed);
}

// ───────────────────────────── Captions & hashtags ─────────────────────────────

const HASHTAG_RE = /(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{2,40})/gu;

/** Extract unique, lower-cased hashtags (max 12) from a caption. */
export function extractHashtags(caption: string): string[] {
  const out = new Set<string>();
  for (const m of caption.matchAll(HASHTAG_RE)) {
    out.add(m[2]!.toLowerCase());
    if (out.size >= 12) break;
  }
  return [...out];
}

// ───────────────────────────── Feed ranking ─────────────────────────────

export const FEED_TABS = ["for_you", "following", "trending", "local", "deals", "competitions"] as const;
export type FeedTab = (typeof FEED_TABS)[number];

export interface RankInput {
  publishedAt: Date;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  /** Viewer follows the business/creator. */
  followed?: boolean;
  /** Video's business category is in the viewer's declared interests. */
  interestMatch?: boolean;
  /** Same country as the viewer. */
  local?: boolean;
  /** X3: category of videos the viewer recently liked or saved. */
  engagedMatch?: boolean;
  /** X3: the viewer asked for less of this business or category. */
  demoted?: boolean;
}

/**
 * Transparent, documented ranking score (see docs/feed-ranking.md):
 * engagement with diminishing returns, divided by a time decay, with small personalisation boosts.
 * Deliberately simple so it can be explained to users and businesses.
 */
export function rankScore(v: RankInput, now: Date = new Date()): number {
  const ageHours = Math.max(0, (now.getTime() - v.publishedAt.getTime()) / 3_600_000);
  const engagement = v.likes * 3 + v.comments * 4 + v.saves * 5 + v.shares * 6 + v.views * 0.25;
  const base = Math.log2(2 + engagement);
  const decay = Math.pow(ageHours / 24 + 1, 1.15);
  let boost = 1;
  if (v.followed) boost *= 1.35;
  if (v.interestMatch) boost *= 1.25;
  if (v.local) boost *= 1.1;
  if (v.engagedMatch && !v.interestMatch) boost *= 1.15;
  if (v.demoted) boost *= 0.35;
  return (base * boost) / decay;
}

/** Trending ignores personalisation and weighs recent velocity more heavily. */
export function trendingScore(v: RankInput, now: Date = new Date()): number {
  const ageHours = Math.max(0, (now.getTime() - v.publishedAt.getTime()) / 3_600_000);
  const engagement = v.likes * 3 + v.comments * 4 + v.saves * 5 + v.shares * 6 + v.views * 0.25;
  return engagement / Math.pow(ageHours + 2, 1.5);
}

// ───────────────────────────── Request schemas ─────────────────────────────

export const VIDEO_VISIBILITY = ["public", "followers", "private"] as const;
export type VideoVisibility = (typeof VIDEO_VISIBILITY)[number];

export const uploadSessionSchema = z.object({
  kind: z.enum(["video", "image"]),
  mimeType: z.enum(ALL_MEDIA_MIME, { message: "Unsupported file type. Use MP4, WebM or MOV video, or JPEG, PNG or WebP images." }),
  byteSize: z.number().int().positive(),
  businessId: z.string().uuid().optional(),
});
export type UploadSessionInput = z.infer<typeof uploadSessionSchema>;

export const createVideoSchema = z.object({
  mediaAssetId: z.string().uuid(),
  businessId: z.string().uuid().optional(),
  caption: z.string().trim().max(2200, "Captions can be up to 2,200 characters").default(""),
  altText: z.string().trim().max(500).optional(),
  visibility: z.enum(VIDEO_VISIBILITY).default("public"),
  isSponsored: z.boolean().default(false),
  allowedCountries: z.array(z.enum(COUNTRY_CODES)).max(50).optional(),
  publish: z.boolean().default(true),
  productIds: z.array(z.string().uuid()).max(5, "Tag up to 5 products").optional(),
  /** Made with another video's sound ("Use this sound"). */
  soundVideoId: z.string().uuid().optional(),
  /** A cover image the creator picked (an uploaded image), instead of the automatic one. */
  coverAssetId: z.string().uuid().optional(),
});
export type CreateVideoInput = z.input<typeof createVideoSchema>;

/** Where a share went (from the share sheet). "native" = the phone's own share menu, "other" = unknown. */
export const SHARE_CHANNELS = [
  "whatsapp", "instagram", "tiktok", "snapchat", "x", "facebook", "telegram", "linkedin", "messenger", "email", "sms",
  "copy", "qr", "download", "story", "native", "other",
] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];
export const shareEventSchema = z.object({ channel: z.enum(SHARE_CHANNELS).default("other") }).default({ channel: "other" });

export const updateVideoSchema = z
  .object({
    caption: z.string().trim().max(2200).optional(),
    altText: z.string().trim().max(500).nullable().optional(),
    visibility: z.enum(VIDEO_VISIBILITY).optional(),
    isSponsored: z.boolean().optional(),
    status: z.enum(["draft", "published", "archived"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type UpdateVideoInput = z.infer<typeof updateVideoSchema>;

export const commentSchema = z.object({
  body: z.string().trim().min(1, "Write something first").max(500, "Comments can be up to 500 characters"),
  parentId: z.string().uuid().optional(),
});

export const viewEventSchema = z.object({
  watchMs: z.number().int().min(0).max(30 * 60 * 1000),
  completed: z.boolean().default(false),
});

export const REPORT_REASONS = [
  "spam", "scam_or_fraud", "misleading_competition", "counterfeit", "hate_or_harassment",
  "violence", "adult_content", "minor_safety", "intellectual_property", "other",
] as const;

export const reportSchema = z.object({
  targetType: z.enum(["video", "comment", "business", "user", "story", "live_event", "live_message", "ad", "review", "community_post"]),
  targetId: z.string().uuid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional(),
});

export const searchSchema = z.object({
  q: z.string().trim().max(80).default(""),
  type: z.enum(["all", "videos", "businesses", "products", "hashtags"]).default("all"),
  category: z.string().max(40).optional(),
  country: z.enum(COUNTRY_CODES).optional(),
  verified: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(40).default(20),
});
