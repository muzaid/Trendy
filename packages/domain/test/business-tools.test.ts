import { describe, expect, it } from "vitest";
import {
  bookingActionCheck, computeGrowthScore, computeSlots, isLateCancel, loyaltyProgramSchema, openingHoursSchema, passportSettingsSchema,
  tierFor, toOpeningHours, tzOffsetMinutes, zonedParts, zonedToUtc, type GrowthInputs,
} from "../src";

describe("time zones", () => {
  it("converts local wall time to UTC", () => {
    expect(new Date(zonedToUtc("2026-12-01", 9 * 60, "Asia/Dubai")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(new Date(zonedToUtc("2026-12-01", 9 * 60, "Asia/Kolkata")).toISOString()).toBe("2026-12-01T03:30:00.000Z");
    expect(tzOffsetMinutes(Date.UTC(2026, 6, 1), "Europe/London")).toBe(60);
    expect(tzOffsetMinutes(Date.UTC(2026, 0, 1), "Europe/London")).toBe(0);
  });
  it("handles daylight-saving days", () => {
    // US clocks go forward on 8 March 2026: 09:00 New York is UTC-4 that day.
    expect(new Date(zonedToUtc("2026-03-08", 9 * 60, "America/New_York")).toISOString()).toBe("2026-03-08T13:00:00.000Z");
    expect(new Date(zonedToUtc("2026-03-07", 9 * 60, "America/New_York")).toISOString()).toBe("2026-03-07T14:00:00.000Z");
    expect(zonedParts(Date.UTC(2026, 2, 8, 13), "America/New_York")).toMatchObject({ day: "2026-03-08", minute: 540, weekday: 0 });
  });
});

describe("booking slots", () => {
  const base = {
    tz: "Asia/Dubai", fromDay: "2026-12-07", days: 2, // Mon 7, Tue 8 Dec 2026
    hours: toOpeningHours([{ weekday: 1, opens: "09:00", closes: "12:00" }, { weekday: 2, opens: "09:00", closes: "10:00" }]),
    closures: new Set<string>(), durationMinutes: 60, bufferMinutes: 0, minNoticeHours: 0, maxAdvanceDays: 60,
    busy: [] as { start: number; end: number }[], now: Date.UTC(2026, 11, 1),
  };
  it("fits slots inside opening hours", () => {
    const s = computeSlots(base);
    expect(s[0]!.slots.map((x) => x.label)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
    expect(s[1]!.slots.map((x) => x.label)).toEqual(["09:00"]);
    expect(s[0]!.slots[0]!.start).toBe("2026-12-07T05:00:00.000Z");
  });
  it("skips busy time plus buffer, closed days, and short notice", () => {
    const busy = [{ start: Date.UTC(2026, 11, 7, 6), end: Date.UTC(2026, 11, 7, 7) }]; // 10:00–11:00 local
    expect(computeSlots({ ...base, busy, bufferMinutes: 15 })[0]!.slots.map((x) => x.label)).toEqual([]); // 9:00 ends 10:00 (+15 buffer overlaps), 11:00 starts within buffer
    expect(computeSlots({ ...base, busy })[0]!.slots.map((x) => x.label)).toEqual(["09:00", "11:00"]);
    expect(computeSlots({ ...base, closures: new Set(["2026-12-07"]) })[0]!.slots).toEqual([]);
    expect(computeSlots({ ...base, now: Date.UTC(2026, 11, 7, 5, 10), minNoticeHours: 1 })[0]!.slots.map((x) => x.label)).toEqual(["10:30", "11:00"]);
    expect(computeSlots({ ...base, maxAdvanceDays: 1 })[0]!.slots).toEqual([]);
  });
  it("validates opening hours", () => {
    expect(openingHoursSchema.safeParse({ timeZone: "Asia/Dubai", hours: [{ weekday: 1, opens: "12:00", closes: "09:00" }] }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ timeZone: "Asia/Dubai", hours: [{ weekday: 1, opens: "09:00", closes: "12:00" }, { weekday: 1, opens: "11:00", closes: "13:00" }] }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ timeZone: "Nowhere/City", hours: [] }).success).toBe(false);
  });
});

describe("booking state machine", () => {
  const now = new Date("2026-12-07T08:00:00Z");
  const soon = { status: "confirmed" as const, startAt: new Date("2026-12-07T12:00:00Z") };
  it("only the business confirms, completes or marks no-shows — after the start for the latter", () => {
    expect(bookingActionCheck("confirm", { ...soon, status: "requested" }, "customer", 24, now)).not.toBeNull();
    expect(bookingActionCheck("confirm", { ...soon, status: "requested" }, "business", 24, now)).toBeNull();
    expect(bookingActionCheck("complete", soon, "business", 24, now)).toMatch(/after the appointment starts/);
    expect(bookingActionCheck("complete", soon, "business", 24, new Date("2026-12-07T13:00:00Z"))).toBeNull();
  });
  it("customers can't reschedule inside the cancellation window, but can cancel (marked late)", () => {
    expect(bookingActionCheck("reschedule", soon, "customer", 24, now)).toMatch(/up to 24 hours/);
    expect(bookingActionCheck("reschedule", soon, "business", 24, now)).toBeNull();
    expect(bookingActionCheck("cancel", soon, "customer", 24, now)).toBeNull();
    expect(isLateCancel(soon.startAt, 24, now)).toBe(true);
    expect(isLateCancel(soon.startAt, 2, now)).toBe(false);
  });
});

describe("loyalty", () => {
  it("tiers by lifetime points", () => {
    const tiers = [{ name: "Gold", minLifetimePoints: 500 }, { name: "Silver", minLifetimePoints: 100 }];
    expect(tierFor(50, tiers)).toEqual({ current: null, next: { name: "Silver", pointsNeeded: 50 } });
    expect(tierFor(120, tiers)).toEqual({ current: "Silver", next: { name: "Gold", pointsNeeded: 380 } });
    expect(tierFor(900, tiers)).toEqual({ current: "Gold", next: null });
  });
  it("needs real terms", () => {
    expect(loyaltyProgramSchema.safeParse({ name: "Club", pointsPerVisit: 10, maxPointsPerIssue: 50, dailyLimitPerMember: 2, terms: "Short" }).success).toBe(false);
  });
});

describe("Growth Score", () => {
  const strong: GrowthInputs = {
    profile: { logo: true, cover: true, description: true, website: true, contactEmail: true, category: true, timeZone: true },
    weeksWithPosts: 8, engagement: { views: 1000, interactions: 100 },
    response: { conversations: 10, answeredWithin24h: 10, supportCasesDue: 2, supportCasesOnTime: 2 },
    campaigns: { prizesDue: 4, prizesOnTime: 4, openDisputes: 0 }, trust: { activeVerificationLevels: 4, openEnforcements: 0 },
  };
  it("scores a complete, active business highly and explains every factor", () => {
    const r = computeGrowthScore(strong);
    expect(r.score).toBe(100);
    expect(r.factors).toHaveLength(6);
    expect(r.factors.every((f) => f.explanation.length > 0)).toBe(true);
    expect(r.note).toMatch(/isn't a forecast of sales/);
  });
  it("leaves out factors without data instead of penalising new businesses", () => {
    const r = computeGrowthScore({ ...strong, engagement: { views: 10, interactions: 0 }, campaigns: { prizesDue: 0, prizesOnTime: 0, openDisputes: 0 } });
    expect(r.factors.find((f) => f.key === "engagement")!.score).toBeNull();
    expect(r.score).toBe(100);
  });
  it("suggests actions for weak factors", () => {
    const r = computeGrowthScore({ ...strong, profile: { ...strong.profile, logo: false, website: false }, weeksWithPosts: 2 });
    expect(r.factors.find((f) => f.key === "profile")!.actions).toEqual(["Add a logo", "Add your website"]);
    expect(r.score).toBeLessThan(100);
  });
});

describe("Business Passport", () => {
  it("verification can't be hidden", () => {
    expect(passportSettingsSchema.safeParse({ hidden: ["verification"] }).success).toBe(false);
    expect(passportSettingsSchema.safeParse({ hidden: ["reviews", "loyalty"] }).success).toBe(true);
  });
});
