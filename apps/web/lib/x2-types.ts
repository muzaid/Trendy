/** Response shapes for the X2 business tools (bookings, CRM, loyalty, Growth Score, Passport, reviews). */

export interface BookingDto {
  id: string; reference: string; status: "requested" | "confirmed" | "declined" | "cancelled" | "completed" | "no_show"; statusLabel: string;
  startAt: string; endAt: string; timeZone: string; localDay: string; localTime: string;
  priceMinor: number | null; currency: string; customerNote: string | null; businessNote: string | null;
  cancelledBy: string | null; cancelReason: string | null; lateCancel: boolean; completedAt: string | null; createdAt: string;
  service: string; productId: string; business: { id: string; name: string; slug: string };
  customer: { handle: string; displayName: string } | null; cancelHours: number;
}
export type BookingActionName = "confirm" | "decline" | "cancel" | "reschedule" | "complete" | "no_show";

export interface SlotDay { day: string; slots: { start: string; end: string; label: string }[] }
export interface SlotsResponse { timeZone: string; days: SlotDay[]; settings: { cancelHours: number; autoConfirm: boolean; durationMinutes: number | null; maxAdvanceDays?: number } }

export interface OpeningHoursDto { timeZone: string; hours: { weekday: number; opens: string; closes: string }[]; closures: { day: string; reason?: string }[] }

export interface CrmContactDto {
  id: string; stage: "lead" | "customer" | "inactive"; source: string; labels: string[]; lastInteractionAt: string; createdAt: string;
  vybeUser: boolean; name: string; handle: string | null; avatarUrl: string | null; email: string | null; phone: string | null;
}

export interface LoyaltyProgramDto {
  businessId: string; status: "active" | "paused"; name: string; pointsPerVisit: number; pointsPerBooking: number; maxPointsPerIssue: number;
  dailyLimitPerMember: number; birthdayPoints: number; inactivityExpiryDays: number | null; tiers: { name: string; minLifetimePoints: number }[]; terms: string;
}
export interface LoyaltyRewardDto { id: string; title: string; description: string; costPoints: number; validDays: number; minTier: string | null; active?: boolean }

export interface GrowthFactor { key: string; label: string; weight: number; score: number | null; explanation: string; actions: string[] }
export interface GrowthScoreDto { score: number; factors: GrowthFactor[]; note: string; history: { day: string; score: number }[] }

export interface ReviewDto {
  id: string; rating: number; body: string; createdAt: string; author: { name: string; handle: string }; verified: string;
  businessReply: string | null; repliedAt: string | null;
}
export interface ReviewSummary { count: number; average: number | null; distribution: number[]; latest: ReviewDto[] }

export interface PassportDto {
  businessId: string;
  hidden?: string[];
  sections: {
    verification?: { level: string; label: string; verifies: string; doesNotVerify: string; expiresAt: string | null }[];
    reviews?: ReviewSummary;
    awards?: { competitionsFinished: number; prizesAwarded: number };
    milestones?: { key: string; label: string; at: string | null }[];
    loyalty?: { name: string; pointsPerVisit: number; pointsPerBooking: number; rewards: number };
    catalog?: unknown[];
    campaigns?: { id: string; title: string; endAt: string | null; entries: number }[];
  };
}

