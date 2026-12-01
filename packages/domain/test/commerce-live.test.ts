import { describe, expect, it } from "vitest";
import {
  activeDays, audienceRange, campaignDraftSchema, campaignEstimate, campaignLaunchSchema, campaignMetrics, captionsToVtt, conversionWindowCheck, disclosureLines,
  inSchedule, liveDisclosuresSchema, liveEventV2Schema, livePinsSchema, pinDisclosure, replayAvailable, scheduledDailyBudget,
} from "../src";

const draft = (over: Record<string, unknown> = {}) => ({
  name: "Spring menu", objective: "product_traffic", cta: "shop_now", videoId: "11111111-1111-4111-8111-111111111111", productId: "22222222-2222-4222-8222-222222222222",
  currency: "USD", budget: "50", startAt: "2026-12-07T00:00:00Z", endAt: "2026-12-14T00:00:00Z", countries: ["US"], ...over,
});

describe("Smart Campaign Builder", () => {
  it("ties calls to action and destinations to the goal", () => {
    expect(campaignDraftSchema.safeParse(draft()).success).toBe(true);
    const wrongCta = campaignDraftSchema.safeParse(draft({ cta: "enter_now" }));
    expect(wrongCta.success).toBe(false);
    expect(campaignDraftSchema.safeParse(draft({ productId: null })).success).toBe(false);
    expect(campaignDraftSchema.safeParse(draft({ objective: "competition_entries", cta: "enter_now", productId: null })).success).toBe(false); // needs a competition
    expect(campaignDraftSchema.safeParse(draft({ objective: "views", cta: "learn_more", productId: null, format: "product_video" })).success).toBe(false);
    expect(campaignDraftSchema.safeParse(draft({ minAge: 16 })).success).toBe(false);
    expect(campaignDraftSchema.safeParse(draft({ attributionDays: 14 })).success).toBe(false);
  });

  it("launch needs an explicit confirmation of the same budget and currency", () => {
    const ok = { draft: draft(), confirm: { budget: "50.00", currency: "USD", accepted: true }, requestId: "33333333-3333-4333-8333-333333333333" };
    expect(campaignLaunchSchema.safeParse(ok).success).toBe(true);
    expect(campaignLaunchSchema.safeParse({ ...ok, confirm: { ...ok.confirm, budget: "500" } }).success).toBe(false);
    expect(campaignLaunchSchema.safeParse({ ...ok, confirm: { ...ok.confirm, accepted: false } }).success).toBe(false);
  });

  it("schedules use the campaign's time zone and pace over the days it can deliver", () => {
    const weekdays9to17 = { days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17, timeZone: "Asia/Dubai" };
    expect(inSchedule(weekdays9to17, new Date("2026-12-07T06:00:00Z"))).toBe(true); // Monday 10:00 in Dubai
    expect(inSchedule(weekdays9to17, new Date("2026-12-07T14:00:00Z"))).toBe(false); // 18:00 in Dubai
    expect(inSchedule(weekdays9to17, new Date("2026-12-06T06:00:00Z"))).toBe(false); // Sunday
    expect(inSchedule(null, new Date())).toBe(true);
    const start = new Date("2026-12-07T00:00:00Z"), end = new Date("2026-12-21T00:00:00Z");
    expect(activeDays(weekdays9to17, start, end)).toBe(10);
    expect(activeDays(null, start, end)).toBe(14);
    expect(scheduledDailyBudget(10_000, weekdays9to17, start, end)).toBe(1_000);
    expect(activeDays({ days: [0], startHour: 9, endHour: 10, timeZone: "UTC" }, new Date("2026-12-07T00:00:00Z"), new Date("2026-12-12T00:00:00Z"))).toBe(0);
  });

  it("estimates are arithmetic or based on the business's own history, never invented", () => {
    const none = campaignEstimate({ budgetMinor: 5_000, cpmMinor: 500, audience: 40, activeDays: 7, history: { impressions: 200, clicks: 5, conversions: 0 } });
    expect(none.impressionsMax).toBe(10_000);
    expect(none.audience).toBe("Fewer than 100");
    expect(none.audienceTooSmall).toBe(true);
    expect(none.mayUnderdeliver).toBe(true); // 40 people × 3 a day × 7 days = 840
    expect(none.clicks).toBeNull();
    expect(none.conversions).toBeNull();
    const withHistory = campaignEstimate({ budgetMinor: 5_000, cpmMinor: 500, audience: 50_000, activeDays: 7, history: { impressions: 10_000, clicks: 200, conversions: 10 } });
    expect(withHistory.audience).toBe("10,000–100,000");
    expect(withHistory.clicks).toEqual({ low: 100, high: 300 }); // 2% of 10,000, ±50%
    expect(withHistory.conversions).toEqual({ low: 5, high: 15 });
    expect(withHistory.note).toMatch(/not a guarantee/);
  });

  it("audience ranges hide small counts", () => {
    expect(audienceRange(0)).toBe("Fewer than 100");
    expect(audienceRange(99)).toBe("Fewer than 100");
    expect(audienceRange(150)).toBe("100–1,000");
    expect(audienceRange(250_000)).toBe("100,000+");
  });

  it("rates appear only above minimum volumes", () => {
    const small = campaignMetrics({ impressions: 80, clicks: 4, conversions: 1, conversionValueMinor: 3_000, spentMinor: 40 });
    expect(small).toMatchObject({ ctr: null, conversionRate: null, costPerClickMinor: null, costPerConversionMinor: 40, returnOnSpend: 75 });
    const big = campaignMetrics({ impressions: 4_000, clicks: 40, conversions: 2, conversionValueMinor: 6_000, spentMinor: 2_000 });
    expect(big).toMatchObject({ ctr: 1, conversionRate: 5, costPerClickMinor: 50, costPerConversionMinor: 1_000, returnOnSpend: 3 });
  });

  it("conversions count only after the click and inside the window", () => {
    const click = new Date("2026-12-01T10:00:00Z"), now = new Date("2026-12-20T00:00:00Z");
    expect(conversionWindowCheck(click, new Date("2026-12-03T10:00:00Z"), 7, now).ok).toBe(true);
    expect(conversionWindowCheck(click, new Date("2026-11-30T10:00:00Z"), 7, now).ok).toBe(false);
    expect(conversionWindowCheck(click, new Date("2026-12-09T10:00:01Z"), 7, now).ok).toBe(false);
    expect(conversionWindowCheck(click, new Date("2026-12-25T00:00:00Z"), 28, now).ok).toBe(false); // future
  });
});

describe("live shopping", () => {
  const ev = (over: Record<string, unknown> = {}) => ({ title: "Winter mezze live", scheduledAt: "2026-12-10T18:00:00Z", ...over });
  it("broadcast types and disclosures have rules", () => {
    expect(liveEventV2Schema.safeParse(ev()).success).toBe(true);
    expect(liveEventV2Schema.safeParse(ev({ broadcastType: "shopping" })).success).toBe(false);
    expect(liveEventV2Schema.safeParse(ev({ broadcastType: "shopping", productIds: ["22222222-2222-4222-8222-222222222222"] })).success).toBe(true);
    expect(liveEventV2Schema.safeParse(ev({ broadcastType: "competition" })).success).toBe(false);
    expect(liveDisclosuresSchema.safeParse({ paidPartnership: true }).success).toBe(false);
    const d = liveDisclosuresSchema.parse({ paidPartnership: true, partnerName: "Lumen Skin Lab", affiliateLinks: true });
    expect(disclosureLines(d)).toEqual(["Paid partnership with Lumen Skin Lab", "Some links earn the host a commission"]);
  });

  it("pins are limited to three, each once", () => {
    const id = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
    expect(livePinsSchema.safeParse({ productIds: [id(1), id(2), id(3)] }).success).toBe(true);
    expect(livePinsSchema.safeParse({ productIds: [id(1), id(2), id(3), id(4)] }).success).toBe(false);
    expect(livePinsSchema.safeParse({ productIds: [id(1), id(1)] }).success).toBe(false);
  });

  it("pin disclosures show a changed price and availability", () => {
    expect(pinDisclosure({ businessName: "Saffron", priceAtPin: "$10.00", priceNow: "$12.00", available: true })).toMatch(/Price when pinned: \$10\.00; now \$12\.00/);
    expect(pinDisclosure({ businessName: "Saffron", priceAtPin: "$10.00", priceNow: "$10.00", available: false })).toMatch(/Currently unavailable/);
  });

  it("captions become a WebVTT track timed from the start, with text escaped", () => {
    const start = new Date("2026-12-10T18:00:00Z");
    const vtt = captionsToVtt([
      { text: "Welcome <everyone>", at: new Date("2026-12-10T18:00:05Z") },
      { text: "Next --> the sauce", at: new Date("2026-12-10T18:00:08Z") },
    ], start);
    expect(vtt).toContain("WEBVTT");
    expect(vtt).toContain("00:00:05.000 --> 00:00:08.000\nWelcome &lt;everyone&gt;");
    expect(vtt).toContain("00:00:08.000 --> 00:00:14.000\nNext --&gt; the sauce");
  });

  it("replays last 30 days and respect the business's choice", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    expect(replayAvailable({ status: "ended", endedAt: new Date("2026-12-01T00:00:00Z"), replayEnabled: true }, now)).toBe(true);
    expect(replayAvailable({ status: "ended", endedAt: new Date("2026-11-01T00:00:00Z"), replayEnabled: true }, now)).toBe(false);
    expect(replayAvailable({ status: "ended", endedAt: new Date("2026-12-01T00:00:00Z"), replayEnabled: false }, now)).toBe(false);
    expect(replayAvailable({ status: "stopped", endedAt: new Date("2026-12-01T00:00:00Z"), replayEnabled: true }, now)).toBe(false);
  });
});
