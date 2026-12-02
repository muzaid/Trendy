import type { CompetitionDraft, CompetitionStatus, JudgingConfig } from "@vybe/domain";
import type { ProductDto, VideoDto } from "./types";

export interface PublicPrize {
  id: string; kind: "rank" | "award"; rank: number | null; awardName: string | null; title: string; description: string; prizeType: string;
  valueMinor: number; quantity: number; fulfillmentMethod: string; deliveryDays: number; claimWindowDays: number; shipsTo: string[] | null;
  taxResponsibility: string; restrictions: string; riskTier: string; assurance: "verified" | "declared";
}
export interface PublicReward {
  id: string; title: string; description: string; rewardType: string; completionCriteria: string; unitValueMinor: number; cap: number;
  fulfillmentMethod: string; deliveryDays: number; redeemWithinDays: number; terms: string; assurance: "verified" | "declared";
}
/** Set when a competition limits how many people can take part. */
export interface Places { limit: number; taken: number; left: number; full: boolean }

export interface BizRef { id: string; name: string; slug: string; logoUrl: string | null; verificationStatus: "unverified" | "pending" | "verified" | "rejected" }

export interface CompetitionCard {
  id: string; title: string; tagline: string; format: string; status: CompetitionStatus; startAt: string; endAt: string; resultsBy: string | null; currency: string;
  coverUrl: string | null; judgingMethod: string; countries: string[]; business: BizRef; category: string | null;
  prizes: PublicPrize[]; reward: PublicReward | null; entries: number; places: Places | null;
}

export interface CompetitionDetail {
  competition: CompetitionCard & {
    description: string; engagementMetric: string | null; rubric: { key: string; label: string; weight: number }[];
    eligibility: CompetitionDraft["eligibility"]; entryRules: CompetitionDraft["entryRules"]; rulesVersion: number; cancelReason: string | null;
    finalizedAt: string | null; officialRules: string[]; products: ProductDto[]; judgingConfig: JudgingConfig; tieRule: string;
  };
  viewer: null | {
    eligibility: { eligible: boolean; reasons: { code: string; message: string }[] };
    entries: { id: string; status: string; videoId: string; submittedAt: string; rejectionReason: string | null; objectiveStatus: string | null }[];
    awards: { kind: string; prizeId: string | null; status: string }[];
  };
  preview: boolean;
}

export interface Results {
  finalized: boolean; finalizedAt?: string; method?: string; rulesVersion?: number; rankedEntries?: number; rewardCap?: number | null; participantRewards: number;
  winners: { prize: PublicPrize; rank: number | null; score: string | null; winner: { displayName: string; handle: string; avatarUrl: string | null } | null; video: VideoDto | null; isYou: boolean }[];
}

export interface LaunchCheckResult {
  ready: boolean;
  issues: { code: string; field: string; message: string }[];
  liability: { lines: { label: string; quantity: number; unitMinor: number; totalMinor: number; tier: "low" | "medium" | "high" }[]; totalMinor: number; overallTier: "low" | "medium" | "high" };
  requiresReview: boolean;
  reviewItems: { target: string; label: string; tier: string; state: string }[];
}

export interface ManageData {
  competition: { id: string; status: CompetitionStatus; rulesVersion: number; reviewNote: string | null; publishedAt: string | null; finalizedAt: string | null; cancelReason: string | null; coverUrl: string | null; liabilityMinor: number; riskTier: string };
  draft: CompetitionDraft;
  prizes: { id: string; riskTier: string; assuranceStatus: "none" | "evidence_submitted" | "verified" | "rejected"; assuranceNote: string | null }[];
  reward: { id: string; riskTier: string; assuranceStatus: "none" | "evidence_submitted" | "verified" | "rejected"; assuranceNote: string | null } | null;
  evidence: { id: string; prizeId: string | null; rewardId: string | null; evidenceType: string; note: string; createdAt: string; url: string | null }[];
  launch: LaunchCheckResult;
  entries: { total: number; accepted: number; pending: number } | undefined;
  participants: number;
  places: Places | null;
  ruleVersions: { version: number; createdAt: string }[];
  permissions: { canManage: boolean; canJudge: boolean };
}

export interface ReviewEntry {
  id: string; status: string; submittedAt: string; rejectionReason: string | null; eligibility: Record<string, unknown> | null;
  metricSnapshot: { likes: number; views: number; at: string } | null;
  entrant: { handle: string; displayName: string; avatarUrl: string | null }; video: VideoDto | null; productId: string | null;
  myScore: { scores: Record<string, number>; comment: string | null } | null; judgeCount: number;
  votes: number | null; conflicted: boolean;
  objective: { claimedValue: string | null; evidenceNote: string | null; status: string; verifiedValue: string | null; note: string | null } | null;
  disqualification: { id: string; rule: string; reason: string; appealed: boolean; decision: string | null } | null;
}

export interface ReviewList {
  rubric: { key: string; label: string; weight: number }[]; judgingMethod: string; engagementMetric: string | null; judgingConfig: JudgingConfig;
  viewerRole: "team" | "panel_judge"; canScore: boolean; conflictsDeclared: boolean | null; data: ReviewEntry[];
}

export interface MyEntry {
  id: string; status: string; submittedAt: string; rejectionReason: string | null; publicConsent: boolean;
  competition: { id: string; title: string; status: CompetitionStatus; endAt: string; resultsBy: string | null; currency: string; business: { name: string; slug: string } };
  rank: number | null;
  disqualification: { id: string; rule: string; reason: string; createdAt: string; appealedAt: string | null; appealCaseId: string | null; decision: string | null; decisionNote: string | null } | null;
  objective: { claimedValue: string | null; status: string; verifiedValue: string | null; note: string | null } | null;
  awards: { kind: string; status: string; prize: PublicPrize | null; reward: PublicReward | null }[];
  video: VideoDto | null;
}

export const STATUS_LABEL: Record<CompetitionStatus, string> = {
  draft: "Draft", review_pending: "In review", scheduled: "Upcoming", active: "Open for entries", submission_closed: "Entries closed",
  judging: "Judging", finalized: "Results announced", archived: "Archived", cancelled: "Cancelled",
};
