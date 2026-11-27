/**
 * VYBE BUSINESS — relational schema (M1 identity, tenancy, policy, audit · M2 media, videos, social graph · M3 catalog, analytics roll-ups).
 * Later milestones add content, catalog, competitions and fulfillment tables (see docs/data-model.md).
 *
 * Conventions: UUID PKs, timestamptz created_at/updated_at, lifecycle `status` instead of hard deletes,
 * money as integer minor units + ISO currency, JSONB only for flexible settings.
 */
import { sql } from "drizzle-orm";
import {
  boolean, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
};

export const userStatus = pgEnum("user_status", ["active", "restricted", "suspended", "deleted"]);
export const platformRole = pgEnum("platform_role", ["user", "moderator", "admin"]);
export const businessStatus = pgEnum("business_status", ["active", "restricted", "suspended", "closed"]);
export const verificationStatus = pgEnum("verification_status", ["unverified", "pending", "verified", "rejected"]);
export const businessRole = pgEnum("business_role", ["owner", "admin", "manager", "content_editor", "support_agent", "analyst"]);
export const memberStatus = pgEnum("member_status", ["invited", "active", "removed"]);

// ───────────────────────────── Identity ─────────────────────────────

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    passwordHash: text("password_hash").notNull(),
    birthDate: date("birth_date", { mode: "string" }).notNull(),
    /** Result of the age gate at registration; re-evaluated by competition eligibility. */
    ageAssurance: text("age_assurance").notNull().default("self_declared"),
    country: text("country").notNull(),
    locale: text("locale").notNull().default("en"),
    status: userStatus("status").notNull().default("active"),
    platformRole: platformRole("platform_role").notNull().default("user"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(sql`lower(${t.email})`)],
);

export const userProfiles = pgTable(
  "user_profiles",
  {
    userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    bio: text("bio"),
    privateAccount: boolean("private_account").notNull().default(false),
    interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (t) => [uniqueIndex("user_profiles_handle_uq").on(sql`lower(${t.handle})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** HMAC-SHA256 of the opaque cookie token; the raw token is never stored. */
    tokenHash: text("token_hash").notNull(),
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sessions_token_hash_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** Append-style consent records (terms, privacy, marketing). Latest row per (user, kind) is current. */
export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // terms | privacy | marketing
    granted: boolean("granted").notNull(),
    documentVersion: text("document_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("consents_user_kind_idx").on(t.userId, t.kind)],
);

// ───────────────────────────── Taxonomy & policy ─────────────────────────────

export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  icon: text("icon"),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Restricted categories require extra review / are disabled in some countries. */
  restricted: boolean("restricted").notNull().default(false),
});

export const countries = pgTable("countries", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  currency: text("currency").notNull(),
  regionLabel: text("region_label").notNull().default("Region"),
  enabled: boolean("enabled").notNull().default(true),
});

export const regions = pgTable(
  "regions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull().references(() => countries.code),
    code: text("code").notNull(),
    name: text("name").notNull(),
  },
  (t) => [uniqueIndex("regions_country_code_uq").on(t.countryCode, t.code)],
);

export const countryPolicies = pgTable(
  "country_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    countryCode: text("country_code").notNull().references(() => countries.code),
    featureKey: text("feature_key").notNull(),
    enabled: boolean("enabled").notNull(),
    /** e.g. { "min": 18 } */
    ageRule: jsonb("age_rule").$type<{ min?: number; max?: number }>(),
    policyVersion: integer("policy_version").notNull().default(1),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes"),
  },
  (t) => [uniqueIndex("country_policies_feature_version_uq").on(t.countryCode, t.featureKey, t.policyVersion)],
);

// ───────────────────────────── Businesses (tenants) ─────────────────────────────

export const businesses = pgTable(
  "businesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    tagline: text("tagline"),
    description: text("description"),
    categoryId: uuid("category_id").references(() => categories.id),
    country: text("country").notNull().references(() => countries.code),
    logoUrl: text("logo_url"),
    coverUrl: text("cover_url"),
    websiteUrl: text("website_url"),
    contactEmail: text("contact_email"),
    verificationStatus: verificationStatus("verification_status").notNull().default("unverified"),
    status: businessStatus("status").notNull().default("active"),
    ...timestamps,
  },
  (t) => [uniqueIndex("businesses_slug_uq").on(sql`lower(${t.slug})`), index("businesses_owner_idx").on(t.ownerUserId)],
);

export const businessMembers = pgTable(
  "business_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: businessRole("role").notNull(),
    permissionOverrides: jsonb("permission_overrides").$type<{ grant?: string[]; revoke?: string[] }>(),
    invitedBy: uuid("invited_by").references(() => users.id),
    status: memberStatus("status").notNull().default("active"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("business_members_pair_uq").on(t.businessId, t.userId), index("business_members_user_idx").on(t.userId)],
);

// ───────────────────────────── Audit ─────────────────────────────

/** Append-only. The API never updates or deletes rows in this table. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id),
    businessId: uuid("business_id").references(() => businesses.id),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    requestId: text("request_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_business_idx").on(t.businessId, t.createdAt), index("audit_logs_actor_idx").on(t.actorId)],
);

// ───────────────────────────── Media (M2) ─────────────────────────────

export const mediaKind = pgEnum("media_kind", ["video", "image"]);
export const mediaStatus = pgEnum("media_status", ["pending_upload", "processing", "ready", "failed", "deleted"]);

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    businessId: uuid("business_id").references(() => businesses.id),
    kind: mediaKind("kind").notNull(),
    status: mediaStatus("status").notNull().default("pending_upload"),
    /** Declared at session creation; verified against magic bytes on upload. */
    mimeType: text("mime_type").notNull(),
    declaredBytes: integer("declared_bytes").notNull(),
    byteSize: integer("byte_size"),
    provider: text("provider").notNull(),
    storageKey: text("storage_key"),
    width: integer("width"),
    height: integer("height"),
    durationMs: integer("duration_ms"),
    posterAssetId: uuid("poster_asset_id"),
    checksum: text("checksum"),
    failureReason: text("failure_reason"),
    ...timestamps,
  },
  (t) => [index("media_assets_owner_idx").on(t.ownerUserId)],
);

// ───────────────────────────── Videos (M2) ─────────────────────────────

export const videoStatus = pgEnum("video_status", ["draft", "published", "archived", "deleted"]);
export const videoVisibility = pgEnum("video_visibility", ["public", "followers", "private"]);
export const moderationStatus = pgEnum("moderation_status", ["pending", "approved", "flagged", "rejected"]);

export const videos = pgTable(
  "videos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    businessId: uuid("business_id").references(() => businesses.id),
    mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id),
    caption: text("caption").notNull().default(""),
    altText: text("alt_text"),
    hashtags: text("hashtags").array().notNull().default(sql`'{}'::text[]`),
    visibility: videoVisibility("visibility").notNull().default("public"),
    status: videoStatus("status").notNull().default("draft"),
    moderationStatus: moderationStatus("moderation_status").notNull().default("pending"),
    moderationReason: text("moderation_reason"),
    /** Paid partnership / sponsored disclosure; always labelled in the UI. */
    isSponsored: boolean("is_sponsored").notNull().default(false),
    /** Origin country (drives the Local tab). */
    country: text("country").notNull(),
    /** Null = available everywhere the platform operates. */
    allowedCountries: text("allowed_countries").array(),
    likeCount: integer("like_count").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    saveCount: integer("save_count").notNull().default(0),
    shareCount: integer("share_count").notNull().default(0),
    viewCount: integer("view_count").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("videos_feed_idx").on(t.status, t.moderationStatus, t.publishedAt),
    index("videos_business_idx").on(t.businessId, t.publishedAt),
    index("videos_owner_idx").on(t.ownerUserId),
    index("videos_hashtags_idx").using("gin", t.hashtags),
  ],
);

export const videoMetricsDaily = pgTable(
  "video_metrics_daily",
  {
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    views: integer("views").notNull().default(0),
    uniqueViewers: integer("unique_viewers").notNull().default(0),
    watchMs: integer("watch_ms").notNull().default(0),
    completions: integer("completions").notNull().default(0),
    likes: integer("likes").notNull().default(0),
    comments: integer("comments").notNull().default(0),
    saves: integer("saves").notNull().default(0),
    shares: integer("shares").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.day] })],
);

/** One row per (video, viewer, day) so unique viewers can be counted without storing raw view logs. */
export const videoViewDedupe = pgTable(
  "video_view_dedupe",
  {
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    viewerKey: text("viewer_key").notNull(),
    day: date("day", { mode: "string" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.viewerKey, t.day] })],
);

// ───────────────────────────── Social graph (M2) ─────────────────────────────

export const businessFollows = pgTable(
  "business_follows",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.businessId] }), index("business_follows_business_idx").on(t.businessId)],
);

export const videoLikes = pgTable(
  "video_likes",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.videoId] })],
);

export const videoSaves = pgTable(
  "video_saves",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.videoId] }), index("video_saves_user_idx").on(t.userId, t.createdAt)],
);

export const commentStatus = pgEnum("comment_status", ["visible", "hidden", "deleted"]);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    parentId: uuid("parent_id"),
    body: text("body").notNull(),
    status: commentStatus("status").notNull().default("visible"),
    ...timestamps,
  },
  (t) => [index("comments_video_idx").on(t.videoId, t.createdAt)],
);

// ───────────────────────────── Trust & safety (M2 intake; review tools M7) ─────────────────────────────

export const moderationCases = pgTable(
  "moderation_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reporterId: uuid("reporter_id").references(() => users.id),
    source: text("source").notNull().default("user_report"), // user_report | automated
    reason: text("reason").notNull(),
    details: text("details"),
    status: text("status").notNull().default("open"), // open | in_review | actioned | dismissed
    decision: text("decision"),
    reviewerId: uuid("reviewer_id").references(() => users.id),
    ...timestamps,
  },
  (t) => [
    index("moderation_cases_status_idx").on(t.status, t.createdAt),
    uniqueIndex("moderation_cases_reporter_target_uq").on(t.reporterId, t.targetType, t.targetId),
  ],
);

// ───────────────────────────── Catalog (M3) ─────────────────────────────

export const productStatus = pgEnum("product_status", ["draft", "active", "archived"]);
export const productPolicyStatus = pgEnum("product_policy_status", ["approved", "pending_review", "rejected"]);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    categoryId: uuid("category_id").references(() => categories.id),
    currency: text("currency").notNull(),
    status: productStatus("status").notNull().default("draft"),
    /** Restricted categories require review before the product can be shown publicly. */
    policyStatus: productPolicyStatus("policy_status").notNull().default("approved"),
    policyReason: text("policy_reason"),
    /** Merchant checkout (MVP decision: no platform-native payments yet). */
    checkoutUrl: text("checkout_url"),
    /** Null = ships to all platform countries. */
    shipsTo: text("ships_to").array(),
    deliveryEstimate: text("delivery_estimate"),
    returnsPolicy: text("returns_policy"),
    /** Denormalised for listing/sorting; recomputed whenever variants change. */
    minPriceMinor: integer("min_price_minor"),
    maxPriceMinor: integer("max_price_minor"),
    onSale: boolean("on_sale").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("products_business_idx").on(t.businessId, t.status), index("products_category_idx").on(t.categoryId, t.status)],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sku: text("sku").notNull(),
    priceMinor: integer("price_minor").notNull(),
    compareAtMinor: integer("compare_at_minor"),
    /** Null = inventory not tracked. */
    inventory: integer("inventory"),
    attributes: jsonb("attributes").$type<Record<string, string>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    status: text("status").notNull().default("active"), // active | archived
    ...timestamps,
  },
  (t) => [
    index("product_variants_product_idx").on(t.productId),
    // SKUs are unique per business (case-insensitive), among non-archived variants.
    uniqueIndex("product_variants_sku_uq").on(t.businessId, sql`lower(${t.sku})`).where(sql`${t.status} <> 'archived'`),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.mediaAssetId] })],
);

/** Product tags on videos (max 5 per video, same business). */
export const videoProducts = pgTable(
  "video_products",
  {
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.productId] }), index("video_products_product_idx").on(t.productId)],
);

// ───────────────────────────── Analytics roll-ups (M3) ─────────────────────────────

export const productMetricsDaily = pgTable(
  "product_metrics_daily",
  {
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    views: integer("views").notNull().default(0),
    uniqueViewers: integer("unique_viewers").notNull().default(0),
    outboundClicks: integer("outbound_clicks").notNull().default(0),
    /** Product card impressions/taps inside videos. */
    videoTaps: integer("video_taps").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.productId, t.day] })],
);

export const businessMetricsDaily = pgTable(
  "business_metrics_daily",
  {
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    profileViews: integer("profile_views").notNull().default(0),
    uniqueProfileViewers: integer("unique_profile_viewers").notNull().default(0),
    follows: integer("follows").notNull().default(0),
    unfollows: integer("unfollows").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.day] })],
);

/** Daily de-duplication keys for unique profile/product viewers (no raw view logs stored). */
export const viewDedupe = pgTable(
  "view_dedupe",
  {
    scope: text("scope").notNull(), // "business" | "product"
    targetId: uuid("target_id").notNull(),
    viewerKey: text("viewer_key").notNull(),
    day: date("day", { mode: "string" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.targetId, t.viewerKey, t.day] })],
);

export type Product = typeof products.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type Video = typeof videos.$inferSelect;
export type MediaAsset = typeof mediaAssets.$inferSelect;

export type User = typeof users.$inferSelect;
export type UserProfile = typeof userProfiles.$inferSelect;
export type Business = typeof businesses.$inferSelect;
export type BusinessMember = typeof businessMembers.$inferSelect;
export type Category = typeof categories.$inferSelect;

