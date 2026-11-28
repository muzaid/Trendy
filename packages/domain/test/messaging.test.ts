import { describe, expect, it } from "vitest";
import {
  broadcastEligibility, broadcastSchema, businessSendCheck, categoryOf, channelEnabled, medianFirstResponseMinutes, quietHoursEnd,
  resolvePreferences, respectsQuietHours, type RecipientFacts,
} from "../src";

describe("notification categories & preferences", () => {
  it("maps event types to categories", () => {
    expect(categoryOf("security.new_login")).toBe("security");
    expect(categoryOf("prize.shipped")).toBe("rewards");
    expect(categoryOf("message.reply")).toBe("messages");
    expect(categoryOf("entry.accepted")).toBe("competitions");
    expect(categoryOf("broadcast.sale")).toBe("announcements");
    expect(categoryOf("fulfillment.overdue")).toBe("business");
    expect(categoryOf("inbox.message")).toBe("business");
  });

  it("security and in-app reward notices can't be switched off", () => {
    const p = resolvePreferences({ channels: { security: { in_app: false, email: false }, rewards: { in_app: false, email: false } } as never });
    expect(channelEnabled(p, "security", "email")).toBe(true);
    expect(channelEnabled(p, "security", "in_app")).toBe(true);
    expect(channelEnabled(p, "rewards", "in_app")).toBe(true);
    expect(channelEnabled(p, "rewards", "email")).toBe(false); // email for rewards is optional
  });

  it("business updates default to in-app only", () => {
    const p = resolvePreferences(null);
    expect(channelEnabled(p, "announcements", "in_app")).toBe(true);
    expect(channelEnabled(p, "announcements", "email")).toBe(false);
  });
});

describe("quiet hours", () => {
  const q = { enabled: true, start: "22:00", end: "08:00", timezone: "UTC" };
  it("delays until the window ends, across midnight", () => {
    expect(quietHoursEnd(new Date("2026-12-01T23:30:00Z"), q)?.toISOString()).toBe("2026-12-02T08:00:00.000Z");
    expect(quietHoursEnd(new Date("2026-12-01T03:15:00Z"), q)?.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(quietHoursEnd(new Date("2026-12-01T12:00:00Z"), q)).toBeNull();
  });
  it("uses the person's time zone", () => {
    // 20:00 UTC is 00:00 in Dubai (UTC+4) → quiet until 08:00 Dubai = 04:00 UTC
    expect(quietHoursEnd(new Date("2026-12-01T20:00:00Z"), { ...q, timezone: "Asia/Dubai" })?.toISOString()).toBe("2026-12-02T04:00:00.000Z");
  });
  it("can be disabled and never delays security notices", () => {
    expect(quietHoursEnd(new Date("2026-12-01T23:30:00Z"), { ...q, enabled: false })).toBeNull();
    expect(respectsQuietHours("security")).toBe(false);
    expect(respectsQuietHours("announcements")).toBe(true);
  });
});

describe("broadcast eligibility", () => {
  const NOW = new Date("2026-12-01T12:00:00Z");
  const base: RecipientFacts = {
    subscription: "subscribed", blockedBusiness: false, birthDate: new Date("1990-01-01"), countryBroadcastsEnabled: true, active: true,
    isParticipant: false, isTeamMember: false, fromThisBusinessLast7d: 0, announcementsLast7d: 0, userWeeklyMax: 5,
  };
  const check = (over: Partial<RecipientFacts>, basis: "marketing_opt_in" | "service_relationship" = "marketing_opt_in") => broadcastEligibility(basis, { ...base, ...over }, NOW);

  it("requires an explicit opt-in for marketing", () => {
    expect(check({})).toBeNull();
    expect(check({ subscription: null })).toBe("not_subscribed");
    expect(check({ subscription: "unsubscribed" })).toBe("unsubscribed");
    expect(check({ blockedBusiness: true })).toBe("blocked_business");
  });
  it("never markets to minors", () => {
    expect(check({ birthDate: new Date("2011-04-10") })).toBe("under_age");
  });
  it("applies country policy and frequency caps", () => {
    expect(check({ countryBroadcastsEnabled: false })).toBe("country_disabled");
    expect(check({ fromThisBusinessLast7d: 2 })).toBe("business_cap");
    expect(check({ announcementsLast7d: 5 })).toBe("user_weekly_cap");
    expect(check({ announcementsLast7d: 1, userWeeklyMax: 1 })).toBe("user_weekly_cap");
  });
  it("service notices go to participants only, without marketing consent, but still honour opt-outs", () => {
    expect(check({ subscription: null, isParticipant: true, birthDate: new Date("2011-04-10") }, "service_relationship")).toBeNull();
    expect(check({ subscription: null, isParticipant: false }, "service_relationship")).toBe("not_participant");
    expect(check({ subscription: "unsubscribed", isParticipant: true }, "service_relationship")).toBe("unsubscribed");
  });
  it("excludes the business's own team", () => {
    expect(check({ isTeamMember: true })).toBe("team_member");
  });
});

describe("send limits & validation", () => {
  it("limits businesses to 1 per day and 3 per week", () => {
    expect(businessSendCheck(0, 0).ok).toBe(true);
    expect(businessSendCheck(1, 1).ok).toBe(false);
    expect(businessSendCheck(0, 3).ok).toBe(false);
  });
  it("only reward updates and service notices may go to competition participants", () => {
    const audience = { kind: "competition_participants", competitionId: "00000000-0000-4000-8000-000000000000" };
    expect(broadcastSchema.safeParse({ type: "sale", title: "Big sale", body: "Everything 20% off this week.", audience }).success).toBe(false);
    expect(broadcastSchema.safeParse({ type: "reward_update", title: "Prizes shipping", body: "All prizes ship this Friday.", audience }).success).toBe(true);
  });
  it("links must stay on VYBE", () => {
    const audience = { kind: "subscribers" };
    expect(broadcastSchema.safeParse({ type: "sale", title: "Big sale", body: "Everything 20% off this week.", link: "https://evil.example", audience }).success).toBe(false);
    expect(broadcastSchema.safeParse({ type: "sale", title: "Big sale", body: "Everything 20% off this week.", link: "//evil.example", audience }).success).toBe(false);
    expect(broadcastSchema.safeParse({ type: "sale", title: "Big sale", body: "Everything 20% off this week.", link: "/b/saffron-and-salt", audience }).success).toBe(true);
  });
  it("median first response needs a few samples", () => {
    expect(medianFirstResponseMinutes([5, 10])).toBeNull();
    expect(medianFirstResponseMinutes([5, 10, 60])).toBe(10);
    expect(medianFirstResponseMinutes([5, 10, 20, 60])).toBe(15);
  });
});
