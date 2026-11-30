import { describe, expect, it } from "vitest";
import {
  briefSchema, canCollab, CITIES, commissionFor, computeTrends, deliverableReviewSchema, distanceKm, diversify, feedReasons, nearestCity, rankScore,
  citiesWithin, getCity, type TrendRow,
} from "../src";

describe("feed controls", () => {
  it("explains recommendations with the signals the viewer gave", () => {
    expect(feedReasons({ followed: true, interestMatch: true, engagedMatch: false, local: false, trending: false, businessName: "Northwind", categoryName: "Fitness & Sport" }))
      .toEqual(["You follow Northwind.", "You chose Fitness & Sport as an interest."]);
    expect(feedReasons({ followed: false, interestMatch: false, engagedMatch: false, local: false, trending: false })[0]).toMatch(/recent/);
  });
  it("demoting a business or category lowers its rank", () => {
    const base = { publishedAt: new Date("2026-12-01T00:00:00Z"), views: 100, likes: 10, comments: 2, saves: 1, shares: 0 };
    const now = new Date("2026-12-01T06:00:00Z");
    expect(rankScore({ ...base, demoted: true }, now)).toBeLessThan(rankScore(base, now) * 0.5);
    expect(rankScore({ ...base, engagedMatch: true }, now)).toBeGreaterThan(rankScore(base, now));
  });
  it("spreads out items from the same source", () => {
    const items = ["a1", "a2", "a3", "a4", "b1", "c1"].map((id) => ({ id, src: id[0]! }));
    const out = diversify(items, (x) => x.src, 2, 4).map((x) => x.id);
    expect(out.slice(0, 4)).toEqual(["a1", "a2", "b1", "c1"]);
  });
});

describe("cities", () => {
  it("finds the nearest city and neighbours by distance", () => {
    expect(nearestCity({ lat: 25.1, lng: 55.2 }).id).toBe("ae-dubai");
    expect(Math.round(distanceKm(getCity("ae-dubai")!, getCity("ae-abu-dhabi")!))).toBeGreaterThan(100);
    expect(citiesWithin(getCity("ae-dubai")!, 50).map((c) => c.id)).toEqual(["ae-dubai", "ae-sharjah"]);
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
  });
});

describe("Trend Radar", () => {
  const row = (tag: string, source: string, views: number, prevViews = 0, uniqueViewers = views): TrendRow => ({ tag, videoId: `${tag}-${source}-${views}`, source, views, uniqueViewers, prevViews, interactions: Math.round(views / 10) });
  it("ranks rising topics and explains why", () => {
    const r = computeTrends([row("spicechallenge", "a", 60, 20), row("spicechallenge", "b", 40, 10), row("trail", "a", 50, 100), row("trail", "c", 50, 0)]);
    expect(r.trends[0]!.tag).toBe("spicechallenge");
    expect(r.trends[0]!.signals[0]).toMatch(/up 233%/);
  });
  it("withholds small and single-source topics", () => {
    const r = computeTrends([row("tiny", "a", 10), row("tiny", "b", 5), row("boosted", "a", 500), row("boosted", "b", 10)]);
    expect(r.trends).toEqual([]);
    expect(r.withheld).toEqual({ privacy: 1, concentration: 1 });
  });
});

describe("creators and affiliates", () => {
  it("validates briefs and reviews", () => {
    const b = { title: "Summer menu launch", description: "Show our new summer menu with a short, fun tasting video in our Jumeirah kitchen.", deliverables: "1 video, 30–60 s", currency: "AED", feeMinMinor: 50000, feeMaxMinor: 30000, usageRights: "Organic posts on VYBE for 6 months", applyBy: "2026-12-20T00:00:00Z" };
    expect(briefSchema.safeParse(b).success).toBe(false);
    expect(briefSchema.safeParse({ ...b, feeMaxMinor: 90000 }).success).toBe(true);
    expect(deliverableReviewSchema.safeParse({ decision: "changes" }).success).toBe(false);
    expect(deliverableReviewSchema.safeParse({ decision: "approve" }).success).toBe(true);
  });
  it("collaboration permissions follow the state machine", () => {
    expect(canCollab("accept", "invited", "creator")).toBe(true);
    expect(canCollab("accept", "invited", "business")).toBe(false);
    expect(canCollab("review", "active", "business")).toBe(true);
    expect(canCollab("submit", "completed", "creator")).toBe(false);
  });
  it("commission rounds down", () => {
    expect(commissionFor(9999, 1000)).toBe(999);
    expect(commissionFor(24900, 750)).toBe(1867);
  });
});
