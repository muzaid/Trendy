import type { BusinessPermission, BusinessRole } from "@vybe/domain";

export interface BusinessSummary {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  logoUrl: string | null;
  country: string;
  verificationStatus: "unverified" | "pending" | "verified" | "rejected";
  status: "active" | "restricted" | "suspended" | "closed";
}

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  country: string;
  locale: string;
  timeZone: string | null;
  platformRole: "user" | "moderator" | "admin";
  /** Personal accounts watch, enter and vote; business accounts run competitions in Studio. */
  accountType: "personal" | "business";
  status: string;
  competitionEligibleByAge: boolean;
  profile: {
    handle: string;
    displayName: string;
    avatarUrl: string | null;
    bio: string | null;
    privateAccount: boolean;
    interests: string[];
  };
  memberships: { memberId: string; role: BusinessRole; permissions: BusinessPermission[]; business: BusinessSummary }[];
  pendingInvitations: number;
}

export interface Category { id: string; slug: string; name: string; icon: string | null; restricted: boolean }
export interface Country { code: string; name: string; currency: string; regionLabel: string; regions: { id: string; code: string; name: string }[] }

export interface Workspace {
  business: BusinessSummary & {
    description: string | null;
    coverUrl: string | null;
    websiteUrl: string | null;
    contactEmail: string | null;
    createdAt: string;
    category: { slug: string; name: string } | null;
    /** X3: curated city id for local discovery. */
    city?: string | null;
  };
  membership: { memberId: string; role: BusinessRole; permissions: BusinessPermission[] };
  teamSize: number;
}

export interface TeamMember {
  id: string;
  userId: string;
  role: BusinessRole;
  status: "invited" | "active";
  permissions: BusinessPermission[];
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  email?: string;
  joinedAt: string | null;
  isYou: boolean;
}

export interface AuditEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { handle: string; displayName: string } | null;
}

export interface Invitation {
  id: string;
  role: BusinessRole;
  invitedAt: string;
  invitedBy: { handle: string; displayName: string } | null;
  business: BusinessSummary;
}

export interface VideoDto {
  id: string;
  /** Ads v1: present when this item is a paid placement. */
  sponsored?: { campaignId: string; label: string; cta?: string; destination?: string };
  /** X3: For You only — plain-language reasons for the recommendation. */
  reasons?: string[];
  caption: string;
  altText: string | null;
  hashtags: string[];
  visibility: "public" | "followers" | "private";
  status: "draft" | "published" | "archived" | "deleted";
  isSponsored: boolean;
  country: string;
  publishedAt: string | null;
  playbackUrl: string;
  posterUrl: string | null;
  mimeType: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  counts: { likes: number; comments: number; saves: number; shares: number; views: number };
  creator: { handle: string; displayName: string; avatarUrl: string | null };
  business: { id: string; name: string; slug: string; logoUrl: string | null; verificationStatus: BusinessSummary["verificationStatus"]; country: string; category: string | null } | null;
  viewer: { liked: boolean; saved: boolean; followingBusiness: boolean; isOwner: boolean };
  products: ProductDto[];
  /** Set when this video is an accepted entry in a public competition. */
  competition?: { id: string; title: string; status: "active" | "submission_closed" | "judging" | "finalized"; endAt: string | null; business: { name: string; slug: string }; entryId: string; votingOpen: boolean } | null;
  /** The sound this video uses: its own, or the original it reused ("Use this sound"). */
  sound?: { videoId: string; by: string; title: string };
}

export interface StudioVideo extends VideoDto {
  moderationStatus: "pending" | "approved" | "flagged" | "rejected";
  moderationReason: string | null;
  createdAt: string;
  last28d: { views: number; watchMs: number; completions: number };
}

export interface CommentDto {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  author: { handle: string; displayName: string; avatarUrl: string | null };
  isYours: boolean;
  replies: CommentDto[];
}

export interface PublicBusiness extends BusinessSummary {
  description: string | null;
  coverUrl: string | null;
  websiteUrl: string | null;
  createdAt: string;
  category: { slug: string; name: string } | null;
  stats: { followers: number; videos: number; likes: number };
  viewer: { following: boolean; isMember: boolean; subscribed?: boolean; blocked?: boolean; canMessage?: boolean; conversationId?: string | null };
  /** Prize delivery track record; null until enough prizes have come due. */
  prizeReliability: { onTimeRate: number | null; dueCases: number; verifiedCompletions: number; openDisputes: number } | null;
  /** X1: current verification checks, with exactly what each one covers. */
  verifications?: { level: string; label: string; verifies: string; doesNotVerify: string; method: string; verifiedAt: string | null; expiresAt: string | null }[];
}

export interface FeedPage { tab: string; data: VideoDto[]; nextCursor: string | null }

export interface ProductDto {
  id: string;
  title: string;
  description: string;
  currency: string;
  status: "draft" | "active" | "archived";
  policyStatus?: "approved" | "pending_review" | "rejected";
  policyReason?: string | null;
  price: { min: number; max: number; onSale: boolean; maxDiscountPct: number } | null;
  images: { assetId: string; url: string }[];
  variants: { id: string; title: string; sku?: string; priceMinor: number; compareAtMinor: number | null; inventory?: number | null; attributes: Record<string, string>; available: boolean }[];
  checkoutUrl?: string | null;
  shipsTo: string[] | null;
  deliveryEstimate: string | null;
  returnsPolicy: string | null;
  /** X1: products or services. */
  kind: "product" | "service";
  durationMinutes: number | null;
  serviceLocation: "at_business" | "at_customer" | "online" | null;
  fulfillmentOptions: ("shipping" | "pickup" | "digital")[];
  pickupNote: string | null;
  tags: string[];
  /** X2: booking settings (services only). */
  booking: { bookable: boolean; bufferMinutes: number; minNoticeHours: number; maxAdvanceDays: number; cancelHours: number; autoConfirm: boolean } | null;
  availability: { available: boolean; reason: "unavailable" | "out_of_stock" | "not_shipping_to_country" | null };
  category: { slug: string; name: string } | null;
  business: { id: string; name: string; slug: string; logoUrl: string | null; verificationStatus: BusinessSummary["verificationStatus"]; country: string };
  taggedVideos?: number;
}

export interface AnalyticsDay {
  day: string; views: number; uniqueViewers: number; watchMs: number; completions: number; likes: number; comments: number; saves: number; shares: number;
  profileViews: number; follows: number; unfollows: number; productViews: number; outboundClicks: number; videoTaps: number;
}

export interface Analytics {
  range: { days: number; from: string; to: string; previousFrom: string; previousTo: string };
  totals: Omit<AnalyticsDay, "day"> & { followers: number; netFollows: number };
  previous: Omit<AnalyticsDay, "day">;
  deltas: Record<string, number | null>;
  series: AnalyticsDay[];
  topVideos: { id: string; caption: string; posterUrl: string | null; views: number; likes: number; completionRate: number | null; avgWatchMs: number | null }[];
  topProducts: { id: string; title: string; imageUrl: string | null; views: number; clicks: number; videoTaps: number; clickThroughRate: number | null }[];
  audience: { followers: number; countries: { country: string; followers: number }[]; withheldFollowers: number; minCohort: number };
  /** Shares from the share sheet, by platform, in the selected period. */
  sharesByChannel?: { channel: string; shares: number }[];
  definitions: Record<string, string>;
}
