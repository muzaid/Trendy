/**
 * VYBE BUSINESS — relational schema (M1 identity, tenancy, policy, audit · M2 media, videos, social graph · M3 catalog, analytics roll-ups).
 * Later milestones add content, catalog, competitions and fulfillment tables (see docs/data-model.md).
 *
 * Conventions: UUID PKs, timestamptz created_at/updated_at, lifecycle `status` instead of hard deletes,
 * money as integer minor units + ISO currency, JSONB only for flexible settings.
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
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
    /** IANA time zone chosen by the person (null = use the browser's). */
    timeZone: text("time_zone"),
    status: userStatus("status").notNull().default("active"),
    platformRole: platformRole("platform_role").notNull().default("user"),
    /** "personal" uses the consumer app and can enter competitions; "business" runs businesses in Studio and can't enter, vote or like entries. */
    accountType: text("account_type").notNull().default("personal"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    check("users_account_type_chk", sql`${t.accountType} in ('personal', 'business')`),
  ],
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
    /** Who may invite this person to challenge chains (X4): everyone | businesses_i_follow | nobody. */
    chainInvites: text("chain_invites").notNull().default("everyone"),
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
    /** Last successful MFA check on this session (login or step-up). */
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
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
    /** Set by the fulfilment escalation policy; blocks new competitions until reviewed (appealable). */
    competitionsFrozenAt: timestamp("competitions_frozen_at", { withTimezone: true }),
    competitionsFrozenReason: text("competitions_frozen_reason"),
    /** X2: IANA time zone for opening hours and bookings (null until the business sets it). */
    timeZone: text("time_zone"),
    /** X2: Business Passport — sections the business has hidden from its public page. */
    passportHidden: text("passport_hidden").array().notNull().default(sql`'{}'::text[]`),
    /** X3: city from the curated list, for local discovery (null = not set). */
    city: text("city"),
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
    /** "Use this sound": the original video whose audio this one reuses (always the original, never a copy). */
    soundVideoId: uuid("sound_video_id").references((): AnyPgColumn => videos.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("videos_feed_idx").on(t.status, t.moderationStatus, t.publishedAt),
    index("videos_sound_idx").on(t.soundVideoId),
    index("videos_business_idx").on(t.businessId, t.publishedAt),
    index("videos_owner_idx").on(t.ownerUserId),
    index("videos_hashtags_idx").using("gin", t.hashtags),
  ],
);

/** One row per share from the share sheet: which platform it went to (counts only; no message content). */
export const shareEvents = pgTable(
  "share_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    channel: text("channel").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("share_events_video_idx").on(t.videoId, t.createdAt)],
);

/** A visit that arrived through a shared link (utm_medium=share), by platform. No visitor identity is stored. */
export const shareVisits = pgTable(
  "share_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    videoId: uuid("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("share_visits_video_idx").on(t.videoId, t.createdAt)],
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
    enforcementId: uuid("enforcement_id"),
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
    /** X1: catalog items are products or services. */
    kind: text("kind").notNull().default("product"), // product | service
    /** Services: length of one appointment or session, in minutes. */
    durationMinutes: integer("duration_minutes"),
    /** Services: where it happens. */
    serviceLocation: text("service_location"), // at_business | at_customer | online
    /** Products: how buyers receive it. Empty = not specified (items created before X1). */
    fulfillmentOptions: text("fulfillment_options").array().notNull().default(sql`'{}'::text[]`),
    pickupNote: text("pickup_note"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /** X2 booking settings (services only). */
    bookable: boolean("bookable").notNull().default(false),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    minNoticeHours: integer("min_notice_hours").notNull().default(2),
    maxAdvanceDays: integer("max_advance_days").notNull().default(60),
    cancelHours: integer("cancel_hours").notNull().default(24),
    autoConfirm: boolean("auto_confirm").notNull().default(true),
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

// ───────────────────────────── Competitions (M4) ─────────────────────────────

export const competitionStatus = pgEnum("competition_status", [
  "draft", "review_pending", "scheduled", "active", "submission_closed", "judging", "finalized", "archived", "cancelled",
]);
export const assuranceStatus = pgEnum("assurance_status", ["none", "evidence_submitted", "verified", "rejected"]);
export const entryStatus = pgEnum("entry_status", ["submitted", "under_review", "accepted", "rejected", "withdrawn"]);

export const competitions = pgTable(
  "competitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    tagline: text("tagline").notNull().default(""),
    description: text("description").notNull().default(""),
    format: text("format").notNull(),
    coverAssetId: uuid("cover_asset_id").references(() => mediaAssets.id),
    status: competitionStatus("status").notNull().default("draft"),
    startAt: timestamp("start_at", { withTimezone: true }),
    endAt: timestamp("end_at", { withTimezone: true }),
    resultsBy: timestamp("results_by", { withTimezone: true }),
    currency: text("currency").notNull(),
    judgingMethod: text("judging_method").notNull(),
    engagementMetric: text("engagement_metric"),
    rubric: jsonb("rubric").$type<{ key: string; label: string; weight: number }[]>().notNull().default([]),
    eligibility: jsonb("eligibility").$type<Record<string, unknown>>().notNull(),
    entryRules: jsonb("entry_rules").$type<Record<string, unknown>>().notNull(),
    /** Current published rules version (0 while draft). */
    rulesVersion: integer("rules_version").notNull().default(0),
    liabilityMinor: integer("liability_minor").notNull().default(0),
    riskTier: text("risk_tier").notNull().default("low"),
    reviewNote: text("review_note"),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    submittedBy: uuid("submitted_by").references(() => users.id),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    finalizedBy: uuid("finalized_by").references(() => users.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    /** X4 judging settings (voting caps, hybrid weights, objective metric, panel-only). See judgingConfigSchema. */
    judgingConfig: jsonb("judging_config").$type<Record<string, unknown>>().notNull().default({}),
    /** Staff review of flagged public voting (required before finalising when any entry is flagged). */
    votesReviewedAt: timestamp("votes_reviewed_at", { withTimezone: true }),
    votesReviewedBy: uuid("votes_reviewed_by").references(() => users.id),
    votesReviewNote: text("votes_review_note"),
    /** Draw seed commitment (sha256) for random-draw competitions. */
    drawSeedHash: text("draw_seed_hash"),
    ...timestamps,
  },
  (t) => [index("competitions_business_idx").on(t.businessId, t.status), index("competitions_status_idx").on(t.status, t.endAt)],
);

export const competitionPrizes = pgTable(
  "competition_prizes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // rank | award
    rank: integer("rank"),
    awardName: text("award_name"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    prizeType: text("prize_type").notNull(),
    valueMinor: integer("value_minor").notNull(),
    quantity: integer("quantity").notNull().default(1),
    fulfillmentMethod: text("fulfillment_method").notNull(),
    deliveryDays: integer("delivery_days").notNull(),
    claimWindowDays: integer("claim_window_days").notNull().default(14),
    shipsTo: text("ships_to").array(),
    taxResponsibility: text("tax_responsibility").notNull(),
    restrictions: text("restrictions").notNull().default(""),
    riskTier: text("risk_tier").notNull().default("low"),
    assuranceStatus: assuranceStatus("assurance_status").notNull().default("none"),
    assuranceNote: text("assurance_note"),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("competition_prizes_comp_idx").on(t.competitionId)],
);

/** First-class guaranteed participant reward (one per competition). */
export const participantRewards = pgTable("participant_rewards", {
  id: uuid("id").primaryKey().defaultRandom(),
  competitionId: uuid("competition_id").notNull().unique().references(() => competitions.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  rewardType: text("reward_type").notNull(),
  completionCriteria: text("completion_criteria").notNull(),
  unitValueMinor: integer("unit_value_minor").notNull(),
  cap: integer("cap").notNull(),
  inventoryCommitted: integer("inventory_committed").notNull(),
  fulfillmentMethod: text("fulfillment_method").notNull(),
  deliveryDays: integer("delivery_days").notNull(),
  redeemWithinDays: integer("redeem_within_days").notNull(),
  terms: text("terms").notNull().default(""),
  riskTier: text("risk_tier").notNull().default("low"),
  assuranceStatus: assuranceStatus("assurance_status").notNull().default("none"),
  assuranceNote: text("assurance_note"),
  ...timestamps,
});

/** Proof uploaded for prize/reward assurance (invoice, inventory photo, funding confirmation). */
export const assuranceEvidence = pgTable(
  "assurance_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    prizeId: uuid("prize_id").references(() => competitionPrizes.id, { onDelete: "cascade" }),
    rewardId: uuid("reward_id").references(() => participantRewards.id, { onDelete: "cascade" }),
    mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id),
    evidenceType: text("evidence_type").notNull(), // invoice | inventory_photo | funding_confirmation | provider_confirmation
    note: text("note").notNull().default(""),
    uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assurance_evidence_comp_idx").on(t.competitionId)],
);

export const competitionProducts = pgTable(
  "competition_products",
  {
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.competitionId, t.productId] })],
);

/** Immutable rules snapshots. Entries and results record the version they were made under. */
export const competitionRuleVersions = pgTable(
  "competition_rule_versions",
  {
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    officialRules: text("official_rules").array().notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.competitionId, t.version] })],
);

export const competitionEntries = pgTable(
  "competition_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    videoId: uuid("video_id").notNull().references(() => videos.id),
    productId: uuid("product_id").references(() => products.id),
    status: entryStatus("status").notNull().default("submitted"),
    rulesVersion: integer("rules_version").notNull(),
    eligibilitySnapshot: jsonb("eligibility_snapshot").$type<Record<string, unknown>>().notNull(),
    /** Winner may be named publicly only with this consent. */
    publicConsent: boolean("public_consent").notNull().default(false),
    rejectionReason: text("rejection_reason"),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    /** Engagement snapshot frozen at submission close (for engagement judging). */
    metricSnapshot: jsonb("metric_snapshot").$type<{ likes: number; views: number; at: string }>(),
    /** Objective challenges (X4): the entrant's claimed value + evidence, and the sponsor's verification. */
    claimedValue: text("claimed_value"),
    evidenceNote: text("evidence_note"),
    /** pending | verified | rejected (objective challenges only) */
    objectiveStatus: text("objective_status"),
    verifiedValue: text("verified_value"),
    verificationNote: text("verification_note"),
    verifiedBy: uuid("verified_by").references(() => users.id),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("competition_entries_video_uq").on(t.competitionId, t.videoId),
    index("competition_entries_user_idx").on(t.competitionId, t.userId),
    index("competition_entries_status_idx").on(t.competitionId, t.status),
  ],
);

export const competitionScores = pgTable(
  "competition_scores",
  {
    entryId: uuid("entry_id").notNull().references(() => competitionEntries.id, { onDelete: "cascade" }),
    judgeUserId: uuid("judge_user_id").notNull().references(() => users.id),
    scores: jsonb("scores").$type<Record<string, number>>().notNull(),
    comment: text("comment"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.entryId, t.judgeUserId] })],
);

/** Final, auditable results. One row per ranked entry. */
export const competitionResults = pgTable(
  "competition_results",
  {
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    entryId: uuid("entry_id").notNull().references(() => competitionEntries.id),
    rank: integer("rank").notNull(),
    score: text("score").notNull(),
    prizeId: uuid("prize_id").references(() => competitionPrizes.id),
    rulesVersion: integer("rules_version").notNull(),
    method: text("method").notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
    finalizedBy: uuid("finalized_by").notNull().references(() => users.id),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.competitionId, t.entryId] }), uniqueIndex("competition_results_rank_uq").on(t.competitionId, t.rank)],
);

/**
 * Awards created at finalisation (rank prizes and guaranteed participant rewards).
 * Unique constraints make issuance idempotent. Claim/fulfilment lifecycle is added in M5.
 */
export const competitionAwards = pgTable(
  "competition_awards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // prize | participant_reward
    prizeId: uuid("prize_id").references(() => competitionPrizes.id),
    rewardId: uuid("reward_id").references(() => participantRewards.id),
    entryId: uuid("entry_id").notNull().references(() => competitionEntries.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    status: text("status").notNull().default("awarded"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("competition_awards_prize_user_uq").on(t.competitionId, t.userId, t.kind),
    index("competition_awards_user_idx").on(t.userId),
  ],
);

// ───────────────────────────── Prize assurance & fulfilment (M5) ─────────────────────────────

/** Prize/reward quantity locked for a published competition; can't be reassigned or sold while held. */
export const prizeReservations = pgTable(
  "prize_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    prizeId: uuid("prize_id").references(() => competitionPrizes.id, { onDelete: "cascade" }),
    rewardId: uuid("reward_id").references(() => participantRewards.id, { onDelete: "cascade" }),
    quantityReserved: integer("quantity_reserved").notNull(),
    assuranceType: text("assurance_type").notNull(), // declaration | evidence_and_review
    assuranceStatus: text("assurance_status").notNull(), // declared | verified
    verifiedBy: uuid("verified_by").references(() => users.id),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("prize_reservations_prize_uq").on(t.prizeId), uniqueIndex("prize_reservations_reward_uq").on(t.rewardId)],
);

/** Obligations ledger: expected → reserved → issued → fulfilled/expired, per prize line and reward pool. */
export const rewardLiabilityLedger = pgTable(
  "reward_liability_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    prizeId: uuid("prize_id").references(() => competitionPrizes.id, { onDelete: "cascade" }),
    rewardId: uuid("reward_id").references(() => participantRewards.id, { onDelete: "cascade" }),
    rewardKind: text("reward_kind").notNull(), // prize | participant_reward
    label: text("label").notNull(),
    expectedQuantity: integer("expected_quantity").notNull(),
    reservedQuantity: integer("reserved_quantity").notNull(),
    issuedQuantity: integer("issued_quantity").notNull().default(0),
    fulfilledQuantity: integer("fulfilled_quantity").notNull().default(0),
    expiredQuantity: integer("expired_quantity").notNull().default(0),
    unitValueMinor: integer("unit_value_minor").notNull(),
    currency: text("currency").notNull(),
    reconciliationStatus: text("reconciliation_status").notNull().default("open"), // open | balanced | attention
    ...timestamps,
  },
  (t) => [
    uniqueIndex("ledger_prize_uq").on(t.prizeId),
    uniqueIndex("ledger_reward_uq").on(t.rewardId),
    index("ledger_business_idx").on(t.businessId),
    // A prize can never be issued beyond what was reserved for it.
    check("ledger_issued_within_reserved", sql`${t.issuedQuantity} <= ${t.reservedQuantity}`),
  ],
);

export const fulfillmentStatus = pgEnum("fulfillment_status", ["claim_pending", "claimed", "preparing", "shipped", "delivered", "closed", "disputed", "expired", "cancelled"]);

/** One case per award (rank prize or participant reward). */
export const fulfillmentCases = pgTable(
  "fulfillment_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    awardId: uuid("award_id").notNull().unique().references(() => competitionAwards.id),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id),
    prizeId: uuid("prize_id").references(() => competitionPrizes.id),
    rewardId: uuid("reward_id").references(() => participantRewards.id),
    winnerUserId: uuid("winner_user_id").notNull().references(() => users.id),
    kind: text("kind").notNull(), // prize | participant_reward
    method: text("method").notNull(), // fulfilment method copied from the prize
    deliveryDays: integer("delivery_days").notNull(),
    status: fulfillmentStatus("status").notNull().default("claim_pending"),
    evidenceLevel: text("evidence_level"),
    claimDeadline: timestamp("claim_deadline", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    expiredAt: timestamp("expired_at", { withTimezone: true }),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    providerReference: text("provider_reference"),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    overdueSince: timestamp("overdue_since", { withTimezone: true }),
    disputeReason: text("dispute_reason"),
    disputeDetails: text("dispute_details"),
    disputeOpenedAt: timestamp("dispute_opened_at", { withTimezone: true }),
    disputeResolution: text("dispute_resolution"),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** The case this one replaced (alternate winner after an unclaimed prize). */
    replacesCaseId: uuid("replaces_case_id"),
    ...timestamps,
  },
  (t) => [
    index("fulfillment_business_idx").on(t.businessId, t.status),
    index("fulfillment_winner_idx").on(t.winnerUserId),
    index("fulfillment_tracking_idx").on(t.trackingNumber),
    index("fulfillment_competition_idx").on(t.competitionId),
  ],
);

/**
 * Sensitive claim data (address, phone, delivery email, issued codes) — AES-256-GCM encrypted at rest,
 * readable only by the winner and the sponsor's fulfilment team, purged after the retention window.
 */
export const fulfillmentPrivate = pgTable("fulfillment_private", {
  caseId: uuid("case_id").primaryKey().references(() => fulfillmentCases.id, { onDelete: "cascade" }),
  ciphertext: text("ciphertext"),
  keyVersion: integer("key_version").notNull().default(1),
  purgedAt: timestamp("purged_at", { withTimezone: true }),
  ...timestamps,
});

/** Append-only audit trail for every fulfilment step. */
export const fulfillmentEvents = pgTable(
  "fulfillment_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: uuid("case_id").notNull().references(() => fulfillmentCases.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    actorType: text("actor_type").notNull(), // winner | business | provider | staff | system
    actorId: uuid("actor_id").references(() => users.id),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    safeMetadata: jsonb("safe_metadata").$type<Record<string, unknown>>().notNull().default({}),
    evidenceAssetId: uuid("evidence_asset_id").references(() => mediaAssets.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fulfillment_events_case_idx").on(t.caseId, t.createdAt)],
);

/** Carrier webhook idempotency (duplicate deliveries of the same event are ignored). */
export const carrierEvents = pgTable("carrier_events", {
  eventId: text("event_id").primaryKey(),
  trackingNumber: text("tracking_number").notNull(),
  status: text("status").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Opt-in public winner listing (Winners & Rewards Center). Revocable by the winner at any time. */
export const winnerPublications = pgTable(
  "winner_publications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    awardId: uuid("award_id").notNull().unique().references(() => competitionAwards.id),
    caseId: uuid("case_id").references(() => fulfillmentCases.id),
    competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    consent: boolean("consent").notNull().default(false),
    displayNameSnapshot: text("display_name_snapshot").notNull(),
    locationLevel: text("location_level").notNull().default("country"), // none | country | region
    countryCode: text("country_code").notNull(),
    regionId: uuid("region_id").references(() => regions.id),
    mediaPermission: boolean("media_permission").notNull().default(false),
    rank: integer("rank"),
    publicationStart: timestamp("publication_start", { withTimezone: true }).notNull().defaultNow(),
    publicationEnd: timestamp("publication_end", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("winner_publications_listing_idx").on(t.consent, t.publicationStart), index("winner_publications_country_idx").on(t.countryCode)],
);

/** Aggregated sponsor reliability (recomputed by the fulfilment job). */
export const businessFulfillmentMetrics = pgTable("business_fulfillment_metrics", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  dueCases: integer("due_cases").notNull().default(0),
  onTime: integer("on_time").notNull().default(0),
  verifiedCompletions: integer("verified_completions").notNull().default(0),
  unresolvedOverdue: integer("unresolved_overdue").notNull().default(0),
  openDisputes: integer("open_disputes").notNull().default(0),
  disputesUpheld90d: integer("disputes_upheld_90d").notNull().default(0),
  windowDays: integer("window_days").notNull().default(180),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Notification events (one per user per event; dedupe keys make emission idempotent). Every event is recorded;
 * `in_app_visible` is false when the user turned that category off in-app. Channel delivery is logged in
 * `notification_deliveries`.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    category: text("category").notNull().default("business"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    dedupeKey: text("dedupe_key").notNull(),
    inAppVisible: boolean("in_app_visible").notNull().default(true),
    broadcastId: uuid("broadcast_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_broadcast_idx").on(t.broadcastId),
  ],
);

// ───────────────────────────── Milestone 6: delivery, preferences, jobs, inbox, broadcasts ─────────────────────────────

export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  /** Partial Preferences (see domain resolvePreferences); locked channels are forced on when read. */
  prefs: jsonb("prefs").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Delivery log per notification and channel: queued → sent | failed, or suppressed with a reason. */
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationId: uuid("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(), // in_app | email
    status: text("status").notNull(), // queued | sent | suppressed | failed
    reason: text("reason"),
    attempts: integer("attempts").notNull().default(0),
    providerMessageId: text("provider_message_id"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("notification_deliveries_uq").on(t.notificationId, t.channel), index("notification_deliveries_user_idx").on(t.userId, t.createdAt)],
);

/** Durable job queue (Postgres; claimed with FOR UPDATE SKIP LOCKED). See docs/adr/0002-job-queue.md. */
export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("queued"), // queued | running | done | dead
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    dedupeKey: text("dedupe_key"),
    ...timestamps,
  },
  (t) => [index("jobs_ready_idx").on(t.status, t.runAt), uniqueIndex("jobs_dedupe_uq").on(t.dedupeKey)],
);

/** Single-use, hashed tokens for email verification and password reset. */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(), // verify_email | reset_password
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("email_tokens_hash_uq").on(t.tokenHash), index("email_tokens_user_idx").on(t.userId, t.purpose)],
);

/** Per-business marketing consent ("Get updates"). Unsubscribed rows are the business's suppression list. */
export const businessSubscriptions = pgTable(
  "business_subscriptions",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    status: text("status").notNull(), // subscribed | unsubscribed
    source: text("source").notNull().default("profile"), // profile | notification | email | block | seed
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.businessId] }), index("business_subscriptions_biz_idx").on(t.businessId, t.status)],
);

/** Blocks between a person and a business, by either side. */
export const businessBlocks = pgTable(
  "business_blocks",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    blockedBy: text("blocked_by").notNull(), // user | business
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.businessId, t.blockedBy] })],
);

export const broadcasts = pgTable(
  "broadcasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link"),
    audience: jsonb("audience").$type<Record<string, unknown>>().notNull(),
    consentBasis: text("consent_basis").notNull(), // marketing_opt_in | service_relationship
    status: text("status").notNull().default("scheduled"), // scheduled | sending | sent | cancelled
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    eligibleCount: integer("eligible_count").notNull().default(0),
    deliveredCount: integer("delivered_count").notNull().default(0),
    emailCount: integer("email_count").notNull().default(0),
    suppressed: jsonb("suppressed").$type<Record<string, number>>().notNull().default({}),
    opens: integer("opens").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    unsubscribes: integer("unsubscribes").notNull().default(0),
    reports: integer("reports").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("broadcasts_business_idx").on(t.businessId, t.scheduledAt), index("broadcasts_due_idx").on(t.status, t.scheduledAt)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subject: text("subject"),
    /** request (no reply yet) | open | closed | blocked */
    status: text("status").notNull().default("request"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessageSide: text("last_message_side").notNull().default("user"),
    userLastReadAt: timestamp("user_last_read_at", { withTimezone: true }),
    businessLastReadAt: timestamp("business_last_read_at", { withTimezone: true }),
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }),
    unansweredUserMessages: integer("unanswered_user_messages").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("conversations_pair_uq").on(t.businessId, t.userId), index("conversations_business_idx").on(t.businessId, t.lastMessageAt), index("conversations_user_idx").on(t.userId, t.lastMessageAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    senderUserId: uuid("sender_user_id").notNull().references(() => users.id),
    side: text("side").notNull(), // user | business
    body: text("body").notNull(),
    status: text("status").notNull().default("visible"), // visible | held
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const savedReplies = pgTable("saved_replies", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  ...timestamps,
}, (t) => [index("saved_replies_business_idx").on(t.businessId)]);

export type Conversation = typeof conversations.$inferSelect;
export type Broadcast = typeof broadcasts.$inferSelect;
export type Job = typeof jobs.$inferSelect;

export type FulfillmentCase = typeof fulfillmentCases.$inferSelect;

export type Competition = typeof competitions.$inferSelect;
export type CompetitionPrize = typeof competitionPrizes.$inferSelect;
export type ParticipantReward = typeof participantRewards.$inferSelect;
export type CompetitionEntry = typeof competitionEntries.$inferSelect;

export type Product = typeof products.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type Video = typeof videos.$inferSelect;
export type MediaAsset = typeof mediaAssets.$inferSelect;

export type User = typeof users.$inferSelect;
export type UserProfile = typeof userProfiles.$inferSelect;
export type Business = typeof businesses.$inferSelect;
export type BusinessMember = typeof businessMembers.$inferSelect;
export type Category = typeof categories.$inferSelect;


// ───────────────────────────── Milestone 7: Trust & Safety, MFA, stories, live, ads ─────────────────────────────

/** An enforcement decision (immutable; reversal is recorded, never deleted). Strikes drive the repeat-offender policy. */
export const enforcementActions = pgTable(
  "enforcement_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    subjectUserId: uuid("subject_user_id").references(() => users.id),
    subjectBusinessId: uuid("subject_business_id").references(() => businesses.id),
    action: text("action").notNull(),
    policy: text("policy").notNull(),
    note: text("note").notNull(),
    strike: boolean("strike").notNull().default(false),
    automatic: boolean("automatic").notNull().default(false),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversedBy: uuid("reversed_by").references(() => users.id),
  },
  (t) => [index("enforcement_subject_user_idx").on(t.subjectUserId, t.decidedAt), index("enforcement_subject_business_idx").on(t.subjectBusinessId, t.decidedAt), index("enforcement_target_idx").on(t.targetType, t.targetId)],
);

export const appeals = pgTable(
  "appeals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enforcementId: uuid("enforcement_id").notNull().unique().references(() => enforcementActions.id),
    appellantUserId: uuid("appellant_user_id").notNull().references(() => users.id),
    statement: text("statement").notNull(),
    status: text("status").notNull().default("open"), // open | upheld | overturned
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("appeals_status_idx").on(t.status, t.createdAt)],
);

/** TOTP second factor. The secret is AES-GCM encrypted; recovery codes are stored as hashes. */
export const userMfa = pgTable("user_mfa", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  secretCiphertext: text("secret_ciphertext").notNull(),
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  recoveryCodeHashes: text("recovery_code_hashes").array().notNull().default(sql`'{}'::text[]`),
  /** Last accepted TOTP time step — prevents replaying a code. */
  lastStep: bigint("last_step", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mfaChallenges = pgTable("mfa_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stories = pgTable(
  "stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    mediaAssetId: uuid("media_asset_id").notNull().references(() => mediaAssets.id),
    caption: text("caption").notNull().default(""),
    sticker: jsonb("sticker").$type<Record<string, unknown> | null>(),
    status: text("status").notNull().default("active"), // active | removed | deleted
    views: integer("views").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("stories_business_idx").on(t.businessId, t.createdAt), index("stories_live_idx").on(t.status, t.expiresAt)],
);

export const storyViews = pgTable("story_views", {
  storyId: uuid("story_id").notNull().references(() => stories.id, { onDelete: "cascade" }),
  viewerKey: text("viewer_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.storyId, t.viewerKey] })]);

export const liveEvents = pgTable(
  "live_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("scheduled"), // scheduled | live | ended | cancelled | stopped
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    ageRestricted: boolean("age_restricted").notNull().default(false),
    productIds: uuid("product_ids").array().notNull().default(sql`'{}'::uuid[]`),
    pinnedProductId: uuid("pinned_product_id"),
    competitionId: uuid("competition_id").references(() => competitions.id),
    slowModeSeconds: integer("slow_mode_seconds").notNull().default(0),
    blockedKeywords: text("blocked_keywords").array().notNull().default(sql`'{}'::text[]`),
    provider: text("provider").notNull(),
    providerStreamId: text("provider_stream_id"),
    stopReason: text("stop_reason"),
    stoppedBy: uuid("stopped_by").references(() => users.id),
    peakViewers: integer("peak_viewers").notNull().default(0),
    /** X5: general | shopping | launch | q_and_a | tutorial | behind_the_scenes | competition. */
    broadcastType: text("broadcast_type").notNull().default("general"),
    /** X5: up to 3 products pinned at once, in display order (pinnedProductId mirrors the first). */
    pinnedProductIds: uuid("pinned_product_ids").array().notNull().default(sql`'{}'::uuid[]`),
    /** X5: { paidPartnership, partnerName, giftedProducts, affiliateLinks }. */
    disclosures: jsonb("disclosures").$type<{ paidPartnership: boolean; partnerName: string | null; giftedProducts: boolean; affiliateLinks: boolean }>(),
    replayEnabled: boolean("replay_enabled").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("live_events_business_idx").on(t.businessId, t.scheduledAt), index("live_events_status_idx").on(t.status, t.scheduledAt)],
);

export const liveMessages = pgTable(
  "live_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    status: text("status").notNull().default("visible"), // visible | removed
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("live_messages_event_idx").on(t.eventId, t.createdAt)],
);

export const liveTimeouts = pgTable("live_timeouts", {
  eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  until: timestamp("until", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.eventId, t.userId] })]);

/** Live presence (viewer heartbeats) for the viewer count. */
export const livePresence = pgTable("live_presence", {
  eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
  viewerKey: text("viewer_key").notNull(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.eventId, t.viewerKey] })]);

export const adCampaigns = pgTable(
  "ad_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    name: text("name").notNull(),
    objective: text("objective").notNull(),
    videoId: uuid("video_id").notNull().references(() => videos.id),
    currency: text("currency").notNull(),
    budgetMinor: integer("budget_minor").notNull(),
    /** Spend in thousandths of a minor unit (impressions cost fractions of a cent). */
    spentMilli: bigint("spent_milli", { mode: "number" }).notNull().default(0),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    countries: text("countries").array().notNull(),
    minAge: integer("min_age").notNull().default(18),
    status: text("status").notNull().default("in_review"), // in_review | active | paused | rejected | completed
    reviewNote: text("review_note"),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    // ── X5 Smart Campaign Builder ──
    format: text("format").notNull().default("video"), // video | product_video
    cta: text("cta").notNull().default("learn_more"),
    productId: uuid("product_id").references(() => products.id),
    competitionId: uuid("competition_id").references(() => competitions.id),
    /** Category slugs from people's own chosen interests. Empty = no interest targeting. */
    interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
    /** { days, startHour, endHour, timeZone } or null (any time). */
    schedule: jsonb("schedule").$type<{ days: number[]; startHour: number; endHour: number; timeZone: string }>(),
    attributionDays: integer("attribution_days").notNull().default(7),
    /** Snapshot of the labelled estimate the advertiser saw when launching. */
    estimate: jsonb("estimate").$type<Record<string, unknown>>(),
    launchConfirmedAt: timestamp("launch_confirmed_at", { withTimezone: true }),
    clientRequestId: uuid("client_request_id"),
    conversions: integer("conversions").notNull().default(0),
    /** Reported purchase value, net of reported refunds, in the campaign currency's minor units. */
    conversionValueMinor: bigint("conversion_value_minor", { mode: "number" }).notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("ad_campaigns_business_idx").on(t.businessId, t.createdAt), index("ad_campaigns_status_idx").on(t.status, t.endAt),
    uniqueIndex("ad_campaigns_request_uq").on(t.businessId, t.clientRequestId),
  ],
);

/** Daily per-viewer impression counter: frequency caps + dedupe. */
export const adImpressions = pgTable("ad_impressions", {
  campaignId: uuid("campaign_id").notNull().references(() => adCampaigns.id, { onDelete: "cascade" }),
  viewerKey: text("viewer_key").notNull(),
  day: date("day", { mode: "string" }).notNull(),
  count: integer("count").notNull().default(0),
  clicked: boolean("clicked").notNull().default(false),
}, (t) => [primaryKey({ columns: [t.campaignId, t.viewerKey, t.day] })]);

export const adDaily = pgTable("ad_daily", {
  campaignId: uuid("campaign_id").notNull().references(() => adCampaigns.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  impressions: integer("impressions").notNull().default(0),
  clicks: integer("clicks").notNull().default(0),
  spentMilli: bigint("spent_milli", { mode: "number" }).notNull().default(0),
  conversions: integer("conversions").notNull().default(0),
  conversionValueMinor: bigint("conversion_value_minor", { mode: "number" }).notNull().default(0),
}, (t) => [primaryKey({ columns: [t.campaignId, t.day] })]);

/** X5: one click id per viewer, campaign and day. It travels to the merchant so purchases can be reported back. */
export const adClicks = pgTable("ad_clicks", {
  id: uuid("id").primaryKey().defaultRandom(),
  clickId: text("click_id").notNull(),
  campaignId: uuid("campaign_id").notNull().references(() => adCampaigns.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  viewerKey: text("viewer_key").notNull(),
  day: date("day", { mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("ad_clicks_click_uq").on(t.clickId), uniqueIndex("ad_clicks_viewer_uq").on(t.campaignId, t.viewerKey, t.day)]);

/** X5: purchases and refunds reported by the merchant's signed postback. Duplicates are ignored. */
export const adConversions = pgTable("ad_conversions", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => adCampaigns.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  clickId: text("click_id").notNull(),
  orderRef: text("order_ref").notNull(),
  event: text("event").notNull(), // purchase | refund
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  /** Value counted toward the campaign (refunds are negative and never exceed the purchase). */
  countedMinor: integer("counted_minor").notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("ad_conversions_order_uq").on(t.businessId, t.orderRef, t.event), index("ad_conversions_campaign_idx").on(t.campaignId, t.occurredAt)]);

/** X5: when each product was pinned in a live event, with the price at that moment (for disclosures and replays). */
export const livePinEvents = pgTable("live_pin_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  priceMinor: integer("price_minor"),
  currency: text("currency"),
  available: boolean("available").notNull(),
  pinnedBy: uuid("pinned_by").notNull().references(() => users.id),
  pinnedAt: timestamp("pinned_at", { withTimezone: true }).notNull().defaultNow(),
  unpinnedAt: timestamp("unpinned_at", { withTimezone: true }),
}, (t) => [index("live_pin_events_event_idx").on(t.eventId, t.pinnedAt)]);

/** X5: captions typed by the host or a captioner during the live; they become the replay's WebVTT track. */
export const liveCaptions = pgTable("live_captions", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id),
  text: text("text").notNull(),
  status: text("status").notNull().default("visible"), // visible | removed
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("live_captions_event_idx").on(t.eventId, t.at)]);

/** X5: unique viewers who opened a product from a live event (live or replay). */
export const liveProductTaps = pgTable("live_product_taps", {
  eventId: uuid("event_id").notNull().references(() => liveEvents.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  viewerKey: text("viewer_key").notNull(),
  replay: boolean("replay").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.eventId, t.productId, t.viewerKey] })]);

export type EnforcementAction = typeof enforcementActions.$inferSelect;
export type LiveEvent = typeof liveEvents.$inferSelect;
export type AdCampaign = typeof adCampaigns.$inferSelect;
export type Story = typeof stories.$inferSelect;

// ───────────────────────── Expansion X1: foundations ─────────────────────────

/**
 * Feature flags. Defaults live in code (@vybe/domain FEATURE_FLAGS); a row overrides the default.
 * Country and age availability is still decided by the country policy engine.
 */
export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  /** off | staff | on | percentage */
  state: text("state").notNull(),
  percentage: integer("percentage").notNull().default(0),
  /** Null = all countries. */
  countries: text("countries").array(),
  reason: text("reason").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("feature_flags_percentage_ck", sql`${t.percentage} between 0 and 100`)]);

/** Web push subscriptions: one per browser/device a person turned notifications on in. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** The push service URL for this device (unique per browser install). */
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
}, (t) => [uniqueIndex("push_subscriptions_endpoint_uq").on(t.endpoint), index("push_subscriptions_user_idx").on(t.userId)]);

/** Admin-managed site settings (e.g. the order of business profile tabs). Values are validated by the API before saving. */
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  reason: text("reason").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Append-only ledger for points and money owed (loyalty points, creator earnings, commissions).
 * Balances are always sums of entries; corrections are new entries, never updates.
 * `idempotencyKey` makes every posting safe to retry.
 */
export const ledgerEntries = pgTable("ledger_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** loyalty_points | creator_earnings | affiliate_commissions | … */
  ledger: text("ledger").notNull(),
  /** user | business */
  accountType: text("account_type").notNull(),
  accountId: uuid("account_id").notNull(),
  /** Optional partition, e.g. the business whose loyalty program the points belong to. */
  scopeId: uuid("scope_id"),
  /** ISO currency, or "PTS" for points. */
  unit: text("unit").notNull(),
  /** Signed amount in minor units (or points). */
  amount: bigint("amount", { mode: "number" }).notNull(),
  /** available | pending | held */
  bucket: text("bucket").notNull().default("available"),
  kind: text("kind").notNull(),
  referenceType: text("reference_type"),
  referenceId: text("reference_id"),
  memo: text("memo"),
  idempotencyKey: text("idempotency_key").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("ledger_entries_idem_uq").on(t.ledger, t.idempotencyKey),
  index("ledger_entries_account_idx").on(t.ledger, t.accountType, t.accountId, t.scopeId),
]);

/** Support & Dispute Center: one case model for orders, bookings, campaigns, competitions, prizes, accounts and safety. */
export const supportCases = pgTable("support_cases", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Human-friendly case ID shown to people, e.g. VB-7K3Q9P. */
  reference: text("reference").notNull(),
  openedBy: uuid("opened_by").notNull().references(() => users.id),
  category: text("category").notNull(),
  subject: text("subject").notNull(),
  status: text("status").notNull().default("open"),
  /** Who is expected to resolve it: business (its goods, services, prizes) or platform (accounts, safety, VYBE features). */
  responsibility: text("responsibility").notNull(),
  businessId: uuid("business_id").references(() => businesses.id),
  /** Typed link to what the case is about. */
  linkType: text("link_type"),
  linkId: uuid("link_id"),
  priority: integer("priority").notNull().default(0),
  respondBy: timestamp("respond_by", { withTimezone: true }),
  assignedTo: uuid("assigned_to").references(() => users.id),
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  resolution: text("resolution"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex("support_cases_reference_uq").on(t.reference),
  index("support_cases_opener_idx").on(t.openedBy, t.updatedAt),
  index("support_cases_business_idx").on(t.businessId, t.status),
  index("support_cases_status_idx").on(t.status, t.respondBy),
]);

export const supportCaseEvents = pgTable("support_case_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseId: uuid("case_id").notNull().references(() => supportCases.id, { onDelete: "cascade" }),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  /** user | business | staff | system */
  actorSide: text("actor_side").notNull(),
  /** message | evidence | status | escalate | resolve | internal_note */
  kind: text("kind").notNull(),
  body: text("body"),
  evidenceAssetId: uuid("evidence_asset_id").references(() => mediaAssets.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  /** Internal notes are visible to staff only. */
  internal: boolean("internal").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("support_case_events_case_idx").on(t.caseId, t.createdAt)]);

/** Business verification levels: each row is one check, with what was checked, how, and until when. */
export const businessVerifications = pgTable("business_verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  /** contact | identity | registration | campaign */
  level: text("level").notNull(),
  /** pending | verified | rejected | expired | revoked */
  status: text("status").notNull().default("pending"),
  /** email_code | manual_document_review | legacy_manual_review | vendor */
  method: text("method").notNull(),
  /** Submitted details (legal name, registration number, …). Never shown publicly. */
  details: jsonb("details").$type<Record<string, string>>().notNull().default({}),
  documentAssetIds: uuid("document_asset_ids").array().notNull().default(sql`'{}'::uuid[]`),
  /** HMAC of the emailed contact code (contact level only). */
  codeHash: text("code_hash"),
  codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
  codeAttempts: integer("code_attempts").notNull().default(0),
  requestedBy: uuid("requested_by").references(() => users.id),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  note: text("note"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  index("business_verifications_business_idx").on(t.businessId, t.level, t.status),
  // At most one open request per business and level.
  uniqueIndex("business_verifications_pending_uq").on(t.businessId, t.level).where(sql`${t.status} = 'pending'`),
]);

/** Translations of user content. The source text is never changed; machine output is always labelled. */
export const translations = pgTable("translations", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceType: text("source_type").notNull(),
  sourceId: uuid("source_id").notNull(),
  /** sha256 of the source text, so edits invalidate old translations. */
  sourceHash: text("source_hash").notNull(),
  sourceLang: text("source_lang"),
  targetLang: text("target_lang").notNull(),
  text: text("text").notNull(),
  provider: text("provider").notNull(),
  machine: boolean("machine").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("translations_source_uq").on(t.sourceType, t.sourceId, t.targetLang, t.sourceHash)]);

export const translationReports = pgTable("translation_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  translationId: uuid("translation_id").notNull().references(() => translations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  suggestion: text("suggestion"),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("translation_reports_user_uq").on(t.translationId, t.userId)]);

export type SupportCase = typeof supportCases.$inferSelect;
export type BusinessVerification = typeof businessVerifications.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;

// ───────────────────────── Expansion X2: business tools ─────────────────────────

/** Weekly opening hours used for bookings (minutes after local midnight, in the business's time zone). */
export const businessHours = pgTable("business_hours", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  /** 0 = Sunday … 6 = Saturday */
  weekday: integer("weekday").notNull(),
  opensMinute: integer("opens_minute").notNull(),
  closesMinute: integer("closes_minute").notNull(),
}, (t) => [
  index("business_hours_business_idx").on(t.businessId, t.weekday),
  check("business_hours_range_ck", sql`${t.weekday} between 0 and 6 and ${t.opensMinute} >= 0 and ${t.closesMinute} <= 1440 and ${t.opensMinute} < ${t.closesMinute}`),
]);

/** Days the business takes no bookings (holidays, time off), as local dates. */
export const businessClosures = pgTable("business_closures", {
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  reason: text("reason"),
}, (t) => [primaryKey({ columns: [t.businessId, t.day] })]);

/**
 * Appointments. Overlaps are prevented in the API inside a transaction holding a per-business advisory lock
 * (works on PGlite and Postgres); the state machine lives in @vybe/domain (BOOKING_TRANSITIONS).
 */
export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  reference: text("reference").notNull(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  customerId: uuid("customer_id").notNull().references(() => users.id),
  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  endAt: timestamp("end_at", { withTimezone: true }).notNull(),
  /** The business's time zone when booked (times are shown in it). */
  timeZone: text("time_zone").notNull(),
  /** requested | confirmed | declined | cancelled | completed | no_show */
  status: text("status").notNull(),
  priceMinor: integer("price_minor"),
  currency: text("currency").notNull(),
  customerNote: text("customer_note"),
  businessNote: text("business_note"),
  cancelledBy: text("cancelled_by"),
  cancelReason: text("cancel_reason"),
  lateCancel: boolean("late_cancel").notNull().default(false),
  rescheduledFrom: timestamp("rescheduled_from", { withTimezone: true }),
  reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  idempotencyKey: text("idempotency_key"),
  ...timestamps,
}, (t) => [
  uniqueIndex("bookings_reference_uq").on(t.reference),
  uniqueIndex("bookings_idem_uq").on(t.customerId, t.idempotencyKey),
  index("bookings_business_time_idx").on(t.businessId, t.startAt),
  index("bookings_customer_idx").on(t.customerId, t.startAt),
  check("bookings_time_ck", sql`${t.endAt} > ${t.startAt}`),
]);

/** CRM: one record per customer or lead, per business. */
export const crmContacts = pgTable("crm_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  /** VYBE account, when the contact has one. Manual leads have name/email/phone instead. */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name"),
  email: text("email"),
  phone: text("phone"),
  /** lead | customer | inactive */
  stage: text("stage").notNull().default("lead"),
  /** inbox | booking | loyalty | support | manual */
  source: text("source").notNull(),
  labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
  lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid("created_by").references(() => users.id),
  ...timestamps,
}, (t) => [
  uniqueIndex("crm_contacts_user_uq").on(t.businessId, t.userId).where(sql`${t.userId} is not null`),
  index("crm_contacts_business_idx").on(t.businessId, t.lastInteractionAt),
]);

export const crmNotes = pgTable("crm_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").notNull().references(() => crmContacts.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("crm_notes_contact_idx").on(t.contactId, t.createdAt)]);

export const crmFollowUps = pgTable("crm_follow_ups", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").notNull().references(() => crmContacts.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  assignedTo: uuid("assigned_to").notNull().references(() => users.id),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  note: text("note").notNull(),
  /** open | done | cancelled */
  status: text("status").notNull().default("open"),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("crm_follow_ups_due_idx").on(t.status, t.dueAt), index("crm_follow_ups_business_idx").on(t.businessId, t.status)]);

/** Loyalty program settings (one per business). Points live in ledger_entries (ledger "loyalty_points", scope = business). */
export const loyaltyPrograms = pgTable("loyalty_programs", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  /** active | paused */
  status: text("status").notNull().default("active"),
  name: text("name").notNull(),
  pointsPerVisit: integer("points_per_visit").notNull().default(10),
  pointsPerBooking: integer("points_per_booking").notNull().default(0),
  maxPointsPerIssue: integer("max_points_per_issue").notNull().default(100),
  dailyLimitPerMember: integer("daily_limit_per_member").notNull().default(3),
  birthdayPoints: integer("birthday_points").notNull().default(0),
  /** Points expire after this many days without activity (null = never). */
  inactivityExpiryDays: integer("inactivity_expiry_days"),
  tiers: jsonb("tiers").$type<{ name: string; minLifetimePoints: number }[]>().notNull().default([]),
  terms: text("terms").notNull(),
  ...timestamps,
});

export const loyaltyRewards = pgTable("loyalty_rewards", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  costPoints: integer("cost_points").notNull(),
  /** Days a redeemed code stays valid. */
  validDays: integer("valid_days").notNull().default(30),
  /** Minimum tier name required (null = everyone). */
  minTier: text("min_tier"),
  active: boolean("active").notNull().default(true),
  ...timestamps,
}, (t) => [index("loyalty_rewards_business_idx").on(t.businessId, t.active), check("loyalty_rewards_cost_ck", sql`${t.costPoints} > 0`)]);

export const loyaltyMembers = pgTable("loyalty_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Shown to staff at the counter (QR/typed). Not secret, but unguessable. */
  memberCode: text("member_code").notNull(),
  birthdayOptIn: boolean("birthday_opt_in").notNull().default(false),
  lastBirthdayYear: integer("last_birthday_year"),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  leftAt: timestamp("left_at", { withTimezone: true }),
}, (t) => [uniqueIndex("loyalty_members_pair_uq").on(t.businessId, t.userId), uniqueIndex("loyalty_members_code_uq").on(t.memberCode)]);

export const loyaltyRedemptions = pgTable("loyalty_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  memberId: uuid("member_id").notNull().references(() => loyaltyMembers.id, { onDelete: "cascade" }),
  rewardId: uuid("reward_id").notNull().references(() => loyaltyRewards.id),
  points: integer("points").notNull(),
  /** Code the customer shows; staff mark it used once. */
  code: text("code").notNull(),
  /** issued | used | expired | cancelled */
  status: text("status").notNull().default("issued"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  usedBy: uuid("used_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("loyalty_redemptions_code_uq").on(t.code), index("loyalty_redemptions_member_idx").on(t.memberId, t.createdAt)]);

/** Daily Business Growth Score snapshots (explainable factors; never influenced by ad spend). */
export const businessScoreSnapshots = pgTable("business_score_snapshots", {
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  score: integer("score").notNull(),
  factors: jsonb("factors").$type<{ key: string; score: number; weight: number }[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.businessId, t.day] })]);

/** Customer reviews — only from a verified interaction (a completed booking or a used loyalty reward). */
export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(),
  body: text("body").notNull().default(""),
  /** booking | loyalty_redemption */
  basisType: text("basis_type").notNull(),
  basisId: uuid("basis_id").notNull(),
  /** visible | held (automated check) | hidden (removed by moderation) */
  status: text("status").notNull().default("visible"),
  businessReply: text("business_reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex("reviews_basis_uq").on(t.basisType, t.basisId),
  index("reviews_business_idx").on(t.businessId, t.status, t.createdAt),
  check("reviews_rating_ck", sql`${t.rating} between 1 and 5`),
]);

export type Booking = typeof bookings.$inferSelect;
export type CrmContact = typeof crmContacts.$inferSelect;
export type LoyaltyProgram = typeof loyaltyPrograms.$inferSelect;
export type Review = typeof reviews.$inferSelect;

// ───────────────────────── Expansion X3: discovery & creators ─────────────────────────

/** "Show me less of this": the viewer's own feed controls. Reset deletes the rows. */
export const feedFeedback = pgTable("feed_feedback", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** hide_video | less_business | less_category */
  kind: text("kind").notNull(),
  targetId: text("target_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.kind, t.targetId] })]);

/** Opt-in creator profile (any adult can become a creator). */
export const creatorProfiles = pgTable("creator_profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  /** active | paused */
  status: text("status").notNull().default("active"),
  headline: text("headline").notNull(),
  categories: text("categories").array().notNull().default(sql`'{}'::text[]`),
  /** City from the curated list (never a precise location). */
  city: text("city"),
  country: text("country"),
  /** open | limited | closed */
  availability: text("availability").notNull().default("open"),
  /** Free-text guide price, e.g. "From AED 500 per video". No payments run through VYBE yet. */
  ratesNote: text("rates_note"),
  portfolioVideoIds: uuid("portfolio_video_ids").array().notNull().default(sql`'{}'::uuid[]`),
  /** The creator chose to show follower and view counts to businesses. */
  shareAudienceMetrics: boolean("share_audience_metrics").notNull().default(false),
  ...timestamps,
});

/** Sponsorship briefs businesses publish for creators to apply to. */
export const sponsorshipBriefs = pgTable("sponsorship_briefs", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  deliverables: text("deliverables").notNull(),
  categories: text("categories").array().notNull().default(sql`'{}'::text[]`),
  countries: text("countries").array().notNull().default(sql`'{}'::text[]`),
  currency: text("currency").notNull(),
  feeMinMinor: integer("fee_min_minor").notNull(),
  feeMaxMinor: integer("fee_max_minor").notNull(),
  usageRights: text("usage_rights").notNull(),
  applyBy: timestamp("apply_by", { withTimezone: true }).notNull(),
  /** draft | open | closed */
  status: text("status").notNull().default("open"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  ...timestamps,
}, (t) => [index("sponsorship_briefs_status_idx").on(t.status, t.applyBy), check("sponsorship_briefs_fee_ck", sql`${t.feeMinMinor} >= 0 and ${t.feeMaxMinor} >= ${t.feeMinMinor}`)]);

export const creatorApplications = pgTable("creator_applications", {
  id: uuid("id").primaryKey().defaultRandom(),
  briefId: uuid("brief_id").notNull().references(() => sponsorshipBriefs.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  pitch: text("pitch").notNull(),
  proposedFeeMinor: integer("proposed_fee_minor").notNull(),
  /** submitted | shortlisted | accepted | declined | withdrawn */
  status: text("status").notNull().default("submitted"),
  ...timestamps,
}, (t) => [uniqueIndex("creator_applications_pair_uq").on(t.briefId, t.creatorId)]);

/**
 * A collaboration agreement between a business and a creator: fee, deliverables, usage rights and disclosure.
 * State machine in @vybe/domain (COLLAB_TRANSITIONS). The fee is recorded in the creator earnings ledger when
 * the work is approved; no money moves on VYBE until a payout provider is connected.
 */
export const collaborations = pgTable("collaborations", {
  id: uuid("id").primaryKey().defaultRandom(),
  reference: text("reference").notNull(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull().references(() => users.id),
  briefId: uuid("brief_id").references(() => sponsorshipBriefs.id),
  applicationId: uuid("application_id").references(() => creatorApplications.id),
  title: text("title").notNull(),
  brief: text("brief").notNull(),
  currency: text("currency").notNull(),
  feeMinor: integer("fee_minor").notNull(),
  /** How the business may use the content, e.g. "Organic posts on VYBE for 6 months". */
  usageRights: text("usage_rights").notNull(),
  /** invited | active | completed | cancelled | declined */
  status: text("status").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  termsAcceptedAt: timestamp("terms_accepted_at", { withTimezone: true }),
  cancelledBy: text("cancelled_by"),
  cancelReason: text("cancel_reason"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  ...timestamps,
}, (t) => [uniqueIndex("collaborations_reference_uq").on(t.reference), index("collaborations_business_idx").on(t.businessId, t.status), index("collaborations_creator_idx").on(t.creatorId, t.status)]);

export const collaborationDeliverables = pgTable("collaboration_deliverables", {
  id: uuid("id").primaryKey().defaultRandom(),
  collaborationId: uuid("collaboration_id").notNull().references(() => collaborations.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  /** pending | submitted | changes_requested | approved */
  status: text("status").notNull().default("pending"),
  videoId: uuid("video_id").references(() => videos.id),
  feedback: text("feedback"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  position: integer("position").notNull().default(0),
}, (t) => [index("collaboration_deliverables_collab_idx").on(t.collaborationId, t.position)]);

/** Affiliate offers: commission on sales a creator's code or link brings to the business's own checkout. */
export const affiliateOffers = pgTable("affiliate_offers", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  /** Basis points: 1000 = 10%. */
  commissionBps: integer("commission_bps").notNull(),
  /** Days after a click during which a purchase is attributed. */
  attributionDays: integer("attribution_days").notNull().default(30),
  /** Days a commission stays pending (returns window) before it's available. */
  holdDays: integer("hold_days").notNull().default(30),
  /** Products included (empty = whole catalog). */
  productIds: uuid("product_ids").array().notNull().default(sql`'{}'::uuid[]`),
  autoApprove: boolean("auto_approve").notNull().default(true),
  /** active | paused | ended */
  status: text("status").notNull().default("active"),
  terms: text("terms").notNull(),
  ...timestamps,
}, (t) => [index("affiliate_offers_status_idx").on(t.status), check("affiliate_offers_bps_ck", sql`${t.commissionBps} between 1 and 5000`)]);

/** A creator's membership in an offer, with their tracking code. */
export const affiliateLinks = pgTable("affiliate_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  offerId: uuid("offer_id").notNull().references(() => affiliateOffers.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  /** pending | approved | rejected | removed */
  status: text("status").notNull(),
  clicks: integer("clicks").notNull().default(0),
  ...timestamps,
}, (t) => [uniqueIndex("affiliate_links_code_uq").on(t.code), uniqueIndex("affiliate_links_pair_uq").on(t.offerId, t.creatorId)]);

/** Purchases and refunds reported by the business's signed postback. One row per (link, order, event). */
export const affiliateConversions = pgTable("affiliate_conversions", {
  id: uuid("id").primaryKey().defaultRandom(),
  linkId: uuid("link_id").notNull().references(() => affiliateLinks.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  orderRef: text("order_ref").notNull(),
  /** purchase | refund */
  event: text("event").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  commissionMinor: integer("commission_minor").notNull(),
  /** ok | flagged (held for review: self-referral, velocity, mismatch) */
  review: text("review").notNull().default("ok"),
  reviewReason: text("review_reason"),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
  releasedAt: timestamp("released_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("affiliate_conversions_order_uq").on(t.linkId, t.orderRef, t.event), index("affiliate_conversions_release_idx").on(t.releasedAt, t.availableAt)]);

/** Per-business secret for signing affiliate postbacks (stored hashed; shown once). */
export const businessPostbackKeys = pgTable("business_postback_keys", {
  businessId: uuid("business_id").primaryKey().references(() => businesses.id, { onDelete: "cascade" }),
  /** The secret itself is needed to verify HMAC signatures, so it's encrypted, not hashed. */
  secretEnc: text("secret_enc").notNull(),
  lastFour: text("last_four").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Collaboration = typeof collaborations.$inferSelect;
export type AffiliateOffer = typeof affiliateOffers.$inferSelect;
export type CreatorProfile = typeof creatorProfiles.$inferSelect;

// ───────────────────────────── Expansion X4: competitions & community ─────────────────────────────

/** Public votes (public_vote / hybrid). One per voter per entry; staff can void with a reason. */
export const competitionVotes = pgTable("competition_votes", {
  id: uuid("id").primaryKey().defaultRandom(),
  competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
  entryId: uuid("entry_id").notNull().references(() => competitionEntries.id, { onDelete: "cascade" }),
  voterUserId: uuid("voter_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** valid | voided */
  status: text("status").notNull().default("valid"),
  voidReason: text("void_reason"),
  voidedBy: uuid("voided_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("competition_votes_uq").on(t.entryId, t.voterUserId),
  index("competition_votes_voter_idx").on(t.competitionId, t.voterUserId, t.createdAt),
]);

/** Invited expert judges and their conflict-of-interest declarations. */
export const competitionJudges = pgTable("competition_judges", {
  competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  invitedBy: uuid("invited_by").notNull().references(() => users.id),
  /** invited | active | declined | removed */
  status: text("status").notNull().default("invited"),
  hasConflict: boolean("has_conflict"),
  conflictEntryIds: jsonb("conflict_entry_ids").$type<string[]>().notNull().default([]),
  conflictNote: text("conflict_note"),
  declaredAt: timestamp("declared_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [primaryKey({ columns: [t.competitionId, t.userId] }), index("competition_judges_user_idx").on(t.userId)]);

/** Disqualifications (with the rule broken) and the entrant's appeal, reviewed by VYBE via the Support Center. */
export const competitionDisqualifications = pgTable("competition_disqualifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  competitionId: uuid("competition_id").notNull().references(() => competitions.id, { onDelete: "cascade" }),
  entryId: uuid("entry_id").notNull().references(() => competitionEntries.id, { onDelete: "cascade" }),
  rule: text("rule").notNull(),
  reason: text("reason").notNull(),
  byUserId: uuid("by_user_id").notNull().references(() => users.id),
  appealStatement: text("appeal_statement"),
  appealCaseId: uuid("appeal_case_id"),
  appealedAt: timestamp("appealed_at", { withTimezone: true }),
  /** null (no decision) | upheld | reinstated */
  decision: text("decision"),
  decisionNote: text("decision_note"),
  decidedBy: uuid("decided_by").references(() => users.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("competition_dq_entry_uq").on(t.entryId), index("competition_dq_comp_idx").on(t.competitionId)]);

/** Challenge chains: a first video and the responses linked to it. */
export const challengeChains = pgTable("challenge_chains", {
  id: uuid("id").primaryKey().defaultRandom(),
  rootVideoId: uuid("root_video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  creatorUserId: uuid("creator_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  competitionId: uuid("competition_id").references(() => competitions.id, { onDelete: "set null" }),
  /** active | closed */
  status: text("status").notNull().default("active"),
  ...timestamps,
}, (t) => [uniqueIndex("challenge_chains_root_uq").on(t.rootVideoId), index("challenge_chains_creator_idx").on(t.creatorUserId)]);

/** One row per response video: which chain, which video it answers (lineage) and its depth. */
export const chainLinks = pgTable("chain_links", {
  videoId: uuid("video_id").primaryKey().references(() => videos.id, { onDelete: "cascade" }),
  chainId: uuid("chain_id").notNull().references(() => challengeChains.id, { onDelete: "cascade" }),
  parentVideoId: uuid("parent_video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  depth: integer("depth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("chain_links_chain_idx").on(t.chainId, t.createdAt), index("chain_links_parent_idx").on(t.parentVideoId)]);

export const chainInvitations = pgTable("chain_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  chainId: uuid("chain_id").notNull().references(() => challengeChains.id, { onDelete: "cascade" }),
  fromUserId: uuid("from_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  toUserId: uuid("to_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** pending | accepted | declined */
  status: text("status").notNull().default("pending"),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("chain_invitations_uq").on(t.chainId, t.toUserId), index("chain_invitations_from_idx").on(t.fromUserId, t.createdAt), index("chain_invitations_to_idx").on(t.toUserId, t.status)]);

/** Evidence-backed achievements for people and businesses. Revoked rows stay (and block re-award) for the audit trail. */
export const achievementAwards = pgTable("achievement_awards", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** user | business */
  subjectType: text("subject_type").notNull(),
  subjectId: uuid("subject_id").notNull(),
  code: text("code").notNull(),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
  awardedAt: timestamp("awarded_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => users.id),
  revokeReason: text("revoke_reason"),
}, (t) => [uniqueIndex("achievement_awards_uq").on(t.subjectType, t.subjectId, t.code), index("achievement_awards_code_idx").on(t.code)]);

export const communities = pgTable("communities", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessId: uuid("business_id").notNull().references(() => businesses.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  rules: text("rules").notNull(),
  /** active | archived (read-only) */
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  ...timestamps,
}, (t) => [uniqueIndex("communities_slug_uq").on(t.slug), index("communities_business_idx").on(t.businessId)]);

export const communityMembers = pgTable("community_members", {
  communityId: uuid("community_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** member | moderator (the business team always moderates) */
  role: text("role").notNull().default("member"),
  rulesAcceptedAt: timestamp("rules_accepted_at", { withTimezone: true }).notNull(),
  mutedUntil: timestamp("muted_until", { withTimezone: true }),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.communityId, t.userId] }), index("community_members_user_idx").on(t.userId)]);

export const communityPosts = pgTable("community_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  communityId: uuid("community_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
  authorUserId: uuid("author_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Replies point at their top-level post (one level of threading). */
  parentId: uuid("parent_id"),
  body: text("body").notNull(),
  /** Posted on behalf of the business (team members only). */
  asBusiness: boolean("as_business").notNull().default(false),
  /** visible | hidden (by a community moderator) | removed (moderator or VYBE) */
  status: text("status").notNull().default("visible"),
  moderationReason: text("moderation_reason"),
  moderatedBy: uuid("moderated_by").references(() => users.id),
  ...timestamps,
}, (t) => [index("community_posts_feed_idx").on(t.communityId, t.parentId, t.createdAt), index("community_posts_author_idx").on(t.authorUserId, t.createdAt)]);

export type Community = typeof communities.$inferSelect;
export type ChallengeChain = typeof challengeChains.$inferSelect;
