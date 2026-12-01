export type FulfillmentStatus = "claim_pending" | "claimed" | "preparing" | "shipped" | "delivered" | "closed" | "disputed" | "expired" | "cancelled";
export type PublicLabel =
  | "Winner announced" | "Prize reserved" | "Delivery in progress" | "Delivered (verified)" | "Delivered (sponsor-reported)"
  | "Redeemed (verified)" | "Under review" | "Unclaimed" | "Cancelled";

export interface ShippingAddress { fullName: string; line1: string; line2?: string; city: string; region?: string; postalCode: string; country: string; phone?: string }

export interface CaseEvent { type: string; actorType: string; toStatus: string | null; at: string; metadata: Record<string, unknown>; evidenceUrl: string | null }

export interface CaseSummary {
  id: string; kind: "prize" | "participant_reward"; method: string; status: FulfillmentStatus; evidenceLevel: string | null; label: PublicLabel;
  claimDeadline: string; claimedAt: string | null; dueAt: string | null; shippedAt: string | null; deliveredAt: string | null; closedAt: string | null; expiredAt: string | null;
  overdue: boolean; carrier: string | null; trackingNumber: string | null;
  dispute: { reason: string; details: string; openedAt: string; resolution: string | null; resolvedAt: string | null } | null;
  canDispute: boolean;
  prize: { id: string; title: string; description: string; rank: number | null; awardName: string | null; kind: string; prizeType: string; valueMinor: number; shipsTo: string[] | null; deliveryDays: number; restrictions: string } | null;
  reward: { id: string; title: string; description: string; unitValueMinor: number; redeemWithinDays: number | null; terms: string } | null;
  competition: { id: string; title: string; currency: string; countries: string[]; rulesVersion: number; rulesUrl: string };
  business: { id: string; name: string; slug: string; logoUrl: string | null; contactEmail: string | null; websiteUrl: string | null; verified: boolean };
  winner: { id: string; displayName: string; handle: string } | null;
  events: CaseEvent[];
}

export interface MyReward extends CaseSummary {
  mine: { shipping: ShippingAddress | null; deliveryEmail: string | null; code: string | null; codeInstructions: string | null } | null;
  publication: { id: string; consent: boolean; locationLevel: "none" | "country" | "region"; regionId: string | null; mediaPermission: boolean } | null;
}

export interface LedgerRow {
  id: string; competitionId: string; competitionTitle: string; competitionStatus: string; label: string; rewardKind: string;
  expectedQuantity: number; reservedQuantity: number; issuedQuantity: number; fulfilledQuantity: number; expiredQuantity: number; outstanding: number;
  unitValueMinor: number; currency: string; reconciliationStatus: string;
}

export interface SponsorDashboard {
  cases: CaseSummary[];
  ledger: LedgerRow[];
  metrics: { dueCases: number; onTime: number; verifiedCompletions: number; unresolvedOverdue: number; openDisputes: number; disputesUpheld90d: number; computedAt: string } | null;
  reliability: { show: boolean; onTimeRate: number | null };
  frozen: { at: string; reason: string | null } | null;
  devTools: boolean;
}

export interface WinnerCard {
  id: string; displayName: string; rank: number | null; publishedAt: string;
  location: { countryCode: string; country: string; region: string | null } | null;
  prize: { title: string; awardName: string | null; valueMinor: number; currency: string; kind: string } | null;
  status: PublicLabel;
  competition: { id: string; title: string };
  business: { name: string; slug: string; logoUrl: string | null; verified: boolean };
  category: { slug: string; name: string } | null;
  video: { id: string; posterUrl: string | null } | null;
}

export interface WinnerStats {
  winners: number; verifiedDeliveries: number; inProgress: number;
  countries: { code: string; name: string; winners: number }[];
  categories: { slug: string; name: string; winners: number }[];
  trend: { weekEnding: string; winners: number }[];
}

export const METHOD_LABEL: Record<string, string> = {
  shipping: "Shipping", digital_code: "Digital code", email_voucher: "Voucher by email", in_person: "Collect in person", payout: "Cash payout",
};

export const EVENT_LABEL: Record<string, string> = {
  awarded: "Prize awarded", alternate_awarded: "Awarded as alternate (previous winner didn't claim)", claim: "Winner claimed the prize", prepare: "Sponsor is preparing it",
  ship: "Shipped", carrier_update: "Carrier update", carrier_delivered: "Carrier confirmed delivery", issue_code: "Code issued", mark_delivered: "Sponsor reported delivery",
  confirm_receipt: "Winner confirmed receipt", dispute: "Problem reported", respond: "Sponsor responded", resolve: "VYBE resolved the report",
  expire: "Claim window closed", passed_to_alternate: "Passed to the next eligible entrant", no_alternate: "No eligible alternate", overdue: "Delivery overdue",
  auto_close: "Closed automatically after the dispute window", cancel: "Cancelled by VYBE",
};

/** Tone for a public label: verified green, sponsor-reported/in-progress amber, problems red. */
export function labelTone(l: PublicLabel): "success" | "warning" | "danger" | "info" | "neutral" {
  if (l === "Delivered (verified)" || l === "Redeemed (verified)") return "success";
  if (l === "Under review" || l === "Cancelled") return "danger";
  if (l === "Unclaimed") return "neutral";
  if (l === "Delivered (sponsor-reported)") return "warning";
  return "info";
}
