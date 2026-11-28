import { describe, expect, it } from "vitest";
import {
  canAct, canStillDispute, claimSchema, deliveryDue, isOverdue, nextAlternate, publicLabel, reliability, shipSchema, shouldFreeze, VERIFIED_LABELS,
} from "../src";

const NOW = new Date("2026-12-01T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe("fulfilment state machine", () => {
  it("only the right actor can advance each step", () => {
    expect(canAct("claim", "claim_pending", "winner").ok).toBe(true);
    expect(canAct("claim", "claim_pending", "business").ok).toBe(false);
    expect(canAct("ship", "preparing", "business")).toEqual({ ok: true, to: "shipped" });
    expect(canAct("ship", "preparing", "winner").ok).toBe(false);
    expect(canAct("confirm_receipt", "delivered", "business").ok).toBe(false); // a sponsor can't confirm on the winner's behalf
    expect(canAct("carrier_delivered", "shipped", "business").ok).toBe(false); // provider evidence can't be self-asserted
    expect(canAct("carrier_delivered", "shipped", "provider").ok).toBe(true);
  });

  it("can't skip steps", () => {
    expect(canAct("ship", "claim_pending", "business").ok).toBe(false); // nothing to ship before the winner claims
    expect(canAct("mark_delivered", "claim_pending", "business").ok).toBe(false);
    expect(canAct("confirm_receipt", "claim_pending", "winner").ok).toBe(false);
    // A winner may confirm receipt early (e.g. hand-delivered): their confirmation is the strongest evidence.
    expect(canAct("confirm_receipt", "shipped", "winner").ok).toBe(true);
  });

  it("a disputed case can only be resolved by VYBE staff", () => {
    expect(canAct("mark_delivered", "disputed", "business").ok).toBe(false);
    expect(canAct("confirm_receipt", "disputed", "winner").ok).toBe(false);
    expect(canAct("auto_close", "disputed", "system").ok).toBe(false);
    expect(canAct("resolve", "disputed", "business").ok).toBe(false);
    expect(canAct("respond", "disputed", "business")).toEqual({ ok: true, to: null }); // a note, not a status change
    expect(canAct("resolve", "disputed", "staff").ok).toBe(true);
  });

  it("only unclaimed prizes expire", () => {
    expect(canAct("expire", "claim_pending", "system").ok).toBe(true);
    expect(canAct("expire", "claimed", "system").ok).toBe(false);
  });
});

describe("deadlines", () => {
  it("overdue once the promised date passes; shipped items get a transit grace period", () => {
    const due = deliveryDue(days(-20), 10); // due 10 days ago
    expect(isOverdue({ status: "claimed", dueAt: due }, NOW)).toBe(true);
    expect(isOverdue({ status: "shipped", dueAt: due }, NOW)).toBe(false); // within 14-day grace
    expect(isOverdue({ status: "shipped", dueAt: days(-15) }, NOW)).toBe(true);
    expect(isOverdue({ status: "delivered", dueAt: days(-30) }, NOW)).toBe(false);
    expect(isOverdue({ status: "claim_pending", dueAt: null }, NOW)).toBe(false);
  });

  it("disputes stay possible until 14 days after closing", () => {
    expect(canStillDispute({ status: "shipped", closedAt: null }, NOW)).toBe(true);
    expect(canStillDispute({ status: "closed", closedAt: days(-13) }, NOW)).toBe(true);
    expect(canStillDispute({ status: "closed", closedAt: days(-15) }, NOW)).toBe(false);
  });
});

describe("public trust labels", () => {
  it("a sponsor's self-report is never shown as verified", () => {
    expect(publicLabel("delivered", "sponsor_reported", "shipping")).toBe("Delivered (sponsor-reported)");
    expect(publicLabel("closed", null, "shipping")).toBe("Delivered (sponsor-reported)");
    expect(publicLabel("delivered", "provider_confirmed", "shipping")).toBe("Delivered (verified)");
    expect(publicLabel("closed", "winner_confirmed", "digital_code")).toBe("Redeemed (verified)");
    expect(VERIFIED_LABELS).not.toContain(publicLabel("delivered", "sponsor_reported", "digital_code"));
    expect(publicLabel("disputed", "provider_confirmed", "shipping")).toBe("Under review");
    expect(publicLabel("expired", null, "shipping")).toBe("Unclaimed");
  });
});

describe("reliability & escalation", () => {
  const m = { dueCases: 0, onTime: 0, unresolvedOverdue: 0, openDisputes: 0, disputesUpheld90d: 0 };
  it("reliability only shows with a meaningful sample", () => {
    expect(reliability({ ...m, dueCases: 2, onTime: 2 }).show).toBe(false);
    expect(reliability({ ...m, dueCases: 4, onTime: 3 })).toEqual({ show: true, onTimeRate: 75 });
  });
  it("freezes new competitions after repeated missed obligations", () => {
    expect(shouldFreeze({ ...m, unresolvedOverdue: 1 }).freeze).toBe(false);
    expect(shouldFreeze({ ...m, unresolvedOverdue: 2 }).freeze).toBe(true);
    expect(shouldFreeze({ ...m, disputesUpheld90d: 2 }).freeze).toBe(true);
  });
});

describe("alternates", () => {
  it("walks the published ranking, skipping anyone already awarded", () => {
    const ranked = [{ entryId: "e1", userId: "u1", rank: 1 }, { entryId: "e2", userId: "u2", rank: 2 }, { entryId: "e3", userId: "u3", rank: 3 }];
    expect(nextAlternate(ranked, new Set(["u1", "u2"]))?.userId).toBe("u3");
    expect(nextAlternate(ranked, new Set(["u1", "u2", "u3"]))).toBeNull();
  });
});

describe("claim & shipping validation", () => {
  it("the winner must confirm they still meet the rules", () => {
    expect(claimSchema.safeParse({}).success).toBe(false);
    expect(claimSchema.safeParse({ confirmEligible: true }).success).toBe(true);
  });
  it("tracking numbers are validated", () => {
    expect(shipSchema.safeParse({ carrier: "DHL", trackingNumber: "abc" }).success).toBe(false);
    expect(shipSchema.safeParse({ carrier: "DHL", trackingNumber: "JD014600006281" }).success).toBe(true);
    expect(shipSchema.safeParse({ carrier: "DHL", trackingNumber: "<script>" }).success).toBe(false);
  });
});
