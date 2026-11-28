/**
 * Prize fulfilment — pure rules. Every award (rank prize or participant reward) becomes a fulfilment case
 * that moves through a server-side state machine. Who may perform each action, and what evidence it
 * requires, is decided here; the API enforces it and records an append-only event for every step.
 */
import { z } from "zod";
import { COUNTRY_CODES } from "./countries";

export const FULFILLMENT_STATUSES = [
  "claim_pending", // winner notified privately, must claim before the deadline
  "claimed", // claim received; prize reserved for this winner
  "preparing", // sponsor is preparing the prize
  "shipped", // in transit (tracking recorded)
  "delivered", // delivered/issued — evidence level recorded
  "closed", // complete (winner confirmed, or dispute window passed with provider evidence)
  "disputed", // winner reported a problem — only VYBE staff can resolve
  "expired", // not claimed in time — passes to the next eligible entrant per the rules
  "cancelled",
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

export const EVIDENCE_LEVELS = ["sponsor_reported", "provider_confirmed", "winner_confirmed", "platform_reviewed"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export type Actor = "winner" | "business" | "provider" | "staff" | "system";

export type FulfillmentAction =
  | "claim" | "prepare" | "ship" | "issue_code" | "mark_delivered" | "carrier_update" | "carrier_delivered"
  | "confirm_receipt" | "dispute" | "respond" | "expire" | "auto_close" | "resolve" | "cancel";

interface Rule { from: FulfillmentStatus[]; actors: Actor[]; to: FulfillmentStatus | null }

/** to=null means the status doesn't change (e.g. a response note) or depends on the outcome (resolve). */
const RULES: Record<FulfillmentAction, Rule> = {
  claim: { from: ["claim_pending"], actors: ["winner"], to: "claimed" },
  prepare: { from: ["claimed"], actors: ["business"], to: "preparing" },
  ship: { from: ["claimed", "preparing"], actors: ["business"], to: "shipped" },
  issue_code: { from: ["claimed", "preparing"], actors: ["business"], to: "delivered" },
  mark_delivered: { from: ["claimed", "preparing", "shipped"], actors: ["business"], to: "delivered" },
  carrier_update: { from: ["shipped"], actors: ["provider"], to: null },
  carrier_delivered: { from: ["shipped"], actors: ["provider"], to: "delivered" },
  confirm_receipt: { from: ["claimed", "preparing", "shipped", "delivered"], actors: ["winner"], to: "closed" },
  dispute: { from: ["claimed", "preparing", "shipped", "delivered", "closed"], actors: ["winner"], to: "disputed" },
  respond: { from: ["disputed"], actors: ["business"], to: null },
  expire: { from: ["claim_pending"], actors: ["system"], to: "expired" },
  auto_close: { from: ["delivered"], actors: ["system"], to: "closed" },
  resolve: { from: ["disputed"], actors: ["staff"], to: null },
  cancel: { from: ["claim_pending", "claimed", "preparing"], actors: ["staff"], to: "cancelled" },
};

export function canAct(action: FulfillmentAction, status: FulfillmentStatus, actor: Actor): { ok: true; to: FulfillmentStatus | null } | { ok: false; reason: string } {
  const r = RULES[action];
  if (!r.actors.includes(actor)) return { ok: false, reason: `Only the ${r.actors.join(" or ")} can do that.` };
  if (!r.from.includes(status)) {
    if (status === "disputed") return { ok: false, reason: "This case is under review by VYBE. Only our team can change it now." };
    return { ok: false, reason: `Not possible while the prize is ${status.replace("_", " ")}.` };
  }
  return { ok: true, to: r.to };
}

export const DISPUTE_WINDOW_DAYS = 14;
export const AUTO_CLOSE_DAYS = 14;
export const SHIPPED_GRACE_DAYS = 14;
export const CLAIM_REMINDER_HOURS = 48;
export const CLAIM_DATA_RETENTION_DAYS = 30;

const DAY = 86_400_000;

export function claimDeadline(awardedAt: Date, claimWindowDays: number) {
  return new Date(awardedAt.getTime() + claimWindowDays * DAY);
}
export function deliveryDue(claimedAt: Date, deliveryDays: number) {
  return new Date(claimedAt.getTime() + deliveryDays * DAY);
}

/** Overdue: not delivered by the promised date (shipped items get a transit grace period). */
export function isOverdue(c: { status: FulfillmentStatus; dueAt: Date | null }, now: Date) {
  if (!c.dueAt) return false;
  if (c.status === "claimed" || c.status === "preparing") return now > c.dueAt;
  if (c.status === "shipped") return now.getTime() > c.dueAt.getTime() + SHIPPED_GRACE_DAYS * DAY;
  return false;
}

/** Can the winner still dispute? Until the case is closed, or within the window after it closed. */
export function canStillDispute(c: { status: FulfillmentStatus; closedAt: Date | null }, now: Date) {
  if (c.status !== "closed") return true;
  return !!c.closedAt && now.getTime() - c.closedAt.getTime() <= DISPUTE_WINDOW_DAYS * DAY;
}

// ───────────────────────────── Public trust labels ─────────────────────────────

export type PublicLabel =
  | "Winner announced" | "Prize reserved" | "Delivery in progress" | "Delivered (verified)" | "Delivered (sponsor-reported)"
  | "Redeemed (verified)" | "Under review" | "Unclaimed" | "Cancelled";

/**
 * The status shown publicly is DERIVED from verified events — never from a sponsor's self-report alone.
 * A sponsor-reported delivery is labelled as such.
 */
export function publicLabel(status: FulfillmentStatus, evidence: EvidenceLevel | null, method: string): PublicLabel {
  const redeem = method === "digital_code" || method === "email_voucher" || method === "in_person";
  switch (status) {
    case "claim_pending": return "Winner announced";
    case "claimed":
    case "preparing": return "Prize reserved";
    case "shipped": return "Delivery in progress";
    case "delivered":
    case "closed":
      if (evidence === "sponsor_reported" || !evidence) return "Delivered (sponsor-reported)";
      return redeem ? "Redeemed (verified)" : "Delivered (verified)";
    case "disputed": return "Under review";
    case "expired": return "Unclaimed";
    default: return "Cancelled";
  }
}

export const VERIFIED_LABELS: PublicLabel[] = ["Delivered (verified)", "Redeemed (verified)"];

// ───────────────────────────── Escalation policy ─────────────────────────────

export interface ReliabilityInput { dueCases: number; onTime: number; unresolvedOverdue: number; openDisputes: number; disputesUpheld90d: number }

/** Business trust indicator — only shown with a meaningful sample. */
export function reliability(m: ReliabilityInput) {
  if (m.dueCases < 3) return { show: false as const, onTimeRate: null };
  return { show: true as const, onTimeRate: Math.round((m.onTime / m.dueCases) * 100) };
}

/**
 * Freeze new competitions when prize obligations are being missed. Documented, reviewable, appealable.
 * Thresholds: 2+ unresolved overdue prizes, or 2+ disputes upheld against the sponsor in 90 days.
 */
export function shouldFreeze(m: ReliabilityInput): { freeze: boolean; reason: string | null } {
  if (m.unresolvedOverdue >= 2) return { freeze: true, reason: `${m.unresolvedOverdue} prizes are overdue for delivery.` };
  if (m.disputesUpheld90d >= 2) return { freeze: true, reason: `${m.disputesUpheld90d} winner disputes were upheld in the last 90 days.` };
  return { freeze: false, reason: null };
}

// ───────────────────────────── Alternate winners ─────────────────────────────

/**
 * When a rank prize goes unclaimed, it passes to the next entrant in the published ranking who
 * hasn't won a prize, is still eligible, and hasn't already let a prize lapse.
 */
export function nextAlternate(ranked: { entryId: string; userId: string; rank: number }[], blockedUserIds: Set<string>) {
  return [...ranked].sort((a, b) => a.rank - b.rank).find((r) => !blockedUserIds.has(r.userId)) ?? null;
}

// ───────────────────────────── Request schemas ─────────────────────────────

export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the recipient's name").max(100),
  line1: z.string().trim().min(3, "Enter the street address").max(120),
  line2: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().min(2, "Enter the city").max(80),
  region: z.string().trim().max(80).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  country: z.enum(COUNTRY_CODES),
  phone: z.string().trim().regex(/^[+\d][\d\s()-]{5,20}$/, "Enter a phone number for the courier").optional().or(z.literal("")),
});
export type ShippingAddress = z.infer<typeof shippingAddressSchema>;

export const claimSchema = z.object({
  /** Required for shipped prizes. */
  shipping: shippingAddressSchema.optional(),
  /** Where to send digital codes / vouchers (defaults to account email). */
  deliveryEmail: z.string().trim().toLowerCase().email().max(254).optional(),
  /** For in-person experiences. */
  note: z.string().trim().max(500).optional(),
  confirmEligible: z.literal(true, { message: "Confirm you still meet the eligibility rules" }),
});

export const shipSchema = z.object({
  carrier: z.string().trim().min(2).max(40),
  trackingNumber: z.string().trim().regex(/^[A-Za-z0-9-]{6,40}$/, "Enter a valid tracking number"),
});

export const issueCodeSchema = z.object({ code: z.string().trim().min(4).max(200), instructions: z.string().trim().max(500).optional() });

export const markDeliveredSchema = z.object({
  evidenceAssetId: z.string().uuid({ message: "Attach proof of delivery or redemption" }),
  note: z.string().trim().min(5, "Describe the evidence").max(500),
});

export const disputeSchema = z.object({
  reason: z.enum(["not_received", "damaged", "wrong_item", "code_invalid", "not_as_described", "other"]),
  details: z.string().trim().min(10, "Tell us what happened").max(2000),
  evidenceAssetId: z.string().uuid().optional(),
});
export const DISPUTE_REASONS: Record<z.infer<typeof disputeSchema>["reason"], string> = {
  not_received: "Never arrived", damaged: "Arrived damaged", wrong_item: "Wrong item", code_invalid: "Code or voucher doesn't work",
  not_as_described: "Not as described in the rules", other: "Something else",
};

export const resolveSchema = z.object({
  outcome: z.enum(["delivered_confirmed", "redeliver", "sponsor_at_fault_closed", "winner_claim_rejected"]),
  note: z.string().trim().min(10).max(2000),
});

export const publicationSettingsSchema = z.object({
  consent: z.boolean(),
  locationLevel: z.enum(["none", "country", "region"]),
  regionId: z.string().uuid().nullable().optional(),
  mediaPermission: z.boolean(),
});

export const winnersQuerySchema = z.object({
  scope: z.enum(["worldwide", "country", "region", "category"]).default("worldwide"),
  country: z.enum(COUNTRY_CODES).optional(),
  region: z.string().uuid().optional(),
  category: z.string().max(40).optional(),
  period: z.enum(["current", "today", "week", "month", "all"]).default("all"),
  rank: z.coerce.number().int().min(1).max(10).optional(),
  status: z.enum(["verified", "in_progress", "all"]).default("all"),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

export const carrierWebhookSchema = z.object({
  eventId: z.string().min(6).max(100),
  trackingNumber: z.string().min(6).max(40),
  status: z.enum(["in_transit", "out_for_delivery", "delivered", "exception"]),
  occurredAt: z.string().datetime(),
});
