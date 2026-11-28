import { describe, expect, it } from "vitest";
import {
  adCampaignSchema, canAppeal, canServe, canTransitionLive, casePriority, chatBlocked, dailyBudget, escalationFor, evaluatePolicy, storySchema,
  type PolicyRow,
} from "../src";

const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;

describe("moderation", () => {
  it("prioritises child safety and fraud, then volume", () => {
    expect(casePriority(["minor_safety"], 1, false)).toBeGreaterThan(casePriority(["scam_or_fraud"], 5, false));
    expect(casePriority(["spam"], 5, false)).toBeGreaterThan(casePriority(["spam"], 1, false));
  });
  it("escalates repeat offenders", () => {
    expect(escalationFor(2)).toBe("none");
    expect(escalationFor(3)).toBe("restrict");
    expect(escalationFor(5)).toBe("suspend");
  });
  it("allows one appeal within 30 days", () => {
    expect(canAppeal(new Date(NOW.getTime() - 29 * DAY), false, NOW).ok).toBe(true);
    expect(canAppeal(new Date(NOW.getTime() - 31 * DAY), false, NOW).ok).toBe(false);
    expect(canAppeal(NOW, true, NOW).ok).toBe(false);
  });
});

describe("policy engine", () => {
  const row = (over: Partial<PolicyRow>): PolicyRow => ({ countryCode: "AE", featureKey: "ads", enabled: true, ageRule: { min: 18 }, policyVersion: 1, effectiveAt: new Date(NOW.getTime() - DAY), ...over });
  it("uses the latest effective version", () => {
    const rows = [row({}), row({ policyVersion: 2, enabled: false })];
    expect(evaluatePolicy(rows, "AE", "ads", 30, NOW)).toMatchObject({ allowed: false, reason: "disabled" });
    const future = [row({}), row({ policyVersion: 2, enabled: false, effectiveAt: new Date(NOW.getTime() + DAY) })];
    expect(evaluatePolicy(future, "AE", "ads", 30, NOW).allowed).toBe(true);
  });
  it("applies age rules and denies unconfigured features", () => {
    expect(evaluatePolicy([row({})], "AE", "ads", 16, NOW)).toMatchObject({ allowed: false, reason: "under_age", minAge: 18 });
    expect(evaluatePolicy([row({})], "GB", "ads", 30, NOW)).toMatchObject({ allowed: false, reason: "not_configured" });
  });
});

describe("live", () => {
  it("only moves forward", () => {
    expect(canTransitionLive("scheduled", "live")).toBe(true);
    expect(canTransitionLive("live", "stopped")).toBe(true);
    expect(canTransitionLive("ended", "live")).toBe(false);
    expect(canTransitionLive("scheduled", "ended")).toBe(false);
  });
  it("keyword filter matches whole words, case-insensitively", () => {
    expect(chatBlocked("Free GIVEAWAY here", ["giveaway"])).toBe(true);
    expect(chatBlocked("giveaways are fun", ["giveaway"])).toBe(false);
    expect(chatBlocked("a.b (c)", ["(c)"])).toBe(true);
  });
});

describe("ads", () => {
  const base = { name: "Winter push", objective: "views", videoId: "00000000-0000-4000-8000-000000000000", currency: "USD", budget: "100", startAt: NOW.toISOString(), endAt: new Date(NOW.getTime() + 10 * DAY).toISOString(), countries: ["US"] };
  it("never targets under-18s and caps duration", () => {
    expect(adCampaignSchema.safeParse({ ...base, minAge: 16 }).success).toBe(false);
    expect(adCampaignSchema.safeParse({ ...base, endAt: new Date(NOW.getTime() + 100 * DAY).toISOString() }).success).toBe(false);
    expect(adCampaignSchema.safeParse(base).success).toBe(true);
  });
  it("paces spend evenly and stops at the budget", () => {
    expect(dailyBudget(10000, NOW, new Date(NOW.getTime() + 10 * DAY))).toBe(1000);
    const c = { status: "active", startAt: NOW, endAt: new Date(NOW.getTime() + 10 * DAY), budgetMinor: 10000, spentMinor: 0, spentTodayMinor: 0 };
    expect(canServe(c, NOW)).toBe(true);
    expect(canServe({ ...c, spentTodayMinor: 1000 }, NOW)).toBe(false);
    expect(canServe({ ...c, spentMinor: 10000 }, NOW)).toBe(false);
    expect(canServe({ ...c, status: "paused" }, NOW)).toBe(false);
    expect(canServe(c, new Date(NOW.getTime() + 11 * DAY))).toBe(false);
  });
});

describe("stories", () => {
  it("link stickers must stay on VYBE", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    expect(storySchema.safeParse({ mediaAssetId: id, sticker: { kind: "link", path: "https://evil.example" } }).success).toBe(false);
    expect(storySchema.safeParse({ mediaAssetId: id, sticker: { kind: "link", path: "/b/saffron-and-salt" } }).success).toBe(true);
  });
});
