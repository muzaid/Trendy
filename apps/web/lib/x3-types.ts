/** Response shapes for X3 (creators, collaborations, affiliates, earnings). */

export interface CreatorProfileDto {
  userId: string; status: "active" | "paused"; headline: string; categories: string[]; city: string | null; country: string | null;
  availability: "open" | "limited" | "closed"; ratesNote: string | null; portfolioVideoIds: string[]; shareAudienceMetrics: boolean;
}
export interface CreatorStats { views90d: number; likes90d: number; videos: number }

export interface BriefDto {
  id: string; businessId: string; title: string; description: string; deliverables: string; categories: string[]; countries: string[]; currency: string;
  feeMinMinor: number; feeMaxMinor: number; usageRights: string; applyBy: string; status: string; createdAt: string;
  business?: { name: string; slug: string; logoUrl: string | null; verified: boolean }; myApplication?: string | null; applications?: number;
}
export interface ApplicationDto {
  id: string; briefId: string; creatorId: string; pitch: string; proposedFeeMinor: number; status: string; createdAt: string;
  title?: string; currency?: string; business?: string;
  creator?: { handle: string; displayName: string; avatarUrl: string | null; headline: string | null; stats: CreatorStats | null };
}
export interface CollabDto {
  id: string; reference: string; businessId: string; creatorId: string; title: string; brief: string; currency: string; feeMinor: number; usageRights: string;
  status: "invited" | "active" | "completed" | "cancelled" | "declined"; statusLabel: string; dueAt: string; termsAcceptedAt: string | null; cancelReason: string | null; completedAt: string | null;
  business: { id: string; name: string; slug: string }; creator: { handle: string; displayName: string }; side: "creator" | "business";
  actions: ("accept" | "decline" | "submit" | "review" | "cancel")[]; disclosureRule: string; paymentNote: string;
  deliverables: { id: string; description: string; status: "pending" | "submitted" | "changes_requested" | "approved"; videoId: string | null; videoUrl: string | null; feedback: string | null }[];
}
export interface OfferDto {
  id: string; businessId: string; title: string; description: string; commissionBps: number; attributionDays: number; holdDays: number; productIds: string[];
  autoApprove: boolean; status: "active" | "paused" | "ended"; terms: string; createdAt: string;
  business?: { name: string; slug: string; logoUrl: string | null }; myLink?: { code: string; status: string } | null;
}
export interface EarningsDto {
  categories: { key: string; label: string; help: string; totals: { currency: string; available: number; pending: number; held: number }[] }[];
  history: { id: string; kind: string; bucket: string; amount: number; currency: string; memo: string | null; business: string | null; at: string }[];
  payouts: { available: boolean; note: string };
}
export const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;
