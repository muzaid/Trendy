/**
 * Expansion X5 demo data: an ended Saffron & Salt live shopping event with a replay (pins, captions, chat,
 * product taps) and a builder campaign waiting for review. No conversions are seeded: purchases only ever
 * come from a store's signed postback. All fictional.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "./client";
import { adCampaigns, businesses, liveCaptions, liveEvents, liveMessages, livePinEvents, livePresence, liveProductTaps, products, videos } from "./schema";

const MIN = 60_000;

export async function seedX5(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const uid = (k: string) => userIds.get(k)!;
  const [saffron] = await db.select().from(businesses).where(eq(businesses.slug, "saffron-and-salt"));
  const [northwind] = await db.select().from(businesses).where(eq(businesses.slug, "northwind-outdoor"));
  const prods = await db.select().from(products).where(and(eq(products.businessId, saffron!.id), eq(products.status, "active"))).limit(3);
  const now = Date.now();
  const startedAt = new Date(now - 26 * 60 * MIN), endedAt = new Date(startedAt.getTime() + 40 * MIN);
  const at = (m: number) => new Date(startedAt.getTime() + m * MIN);

  // Like migration 0011: events from before X5 never offered a replay choice.
  await db.update(liveEvents).set({ replayEnabled: false });
  const [ev] = await db.insert(liveEvents).values({
    businessId: saffron!.id, createdBy: uid("layla"), title: "Spice market live: three blends, one supper",
    description: "Layla cooks with our za'atar, sumac and baharat, and answers your questions.", status: "ended", scheduledAt: startedAt, startedAt, endedAt,
    provider: "mock-live", providerStreamId: "mock-seed-x5", peakViewers: 37, broadcastType: "shopping", productIds: prods.map((p) => p.id),
    pinnedProductIds: [], disclosures: { paidPartnership: false, partnerName: null, giftedProducts: false, affiliateLinks: false }, replayEnabled: true,
  }).returning();
  if (prods[0]) await db.insert(livePinEvents).values({ eventId: ev!.id, productId: prods[0].id, priceMinor: null, currency: prods[0].currency, available: true, pinnedBy: uid("layla"), pinnedAt: at(2), unpinnedAt: at(18) });
  if (prods[1]) await db.insert(livePinEvents).values({ eventId: ev!.id, productId: prods[1].id, priceMinor: null, currency: prods[1].currency, available: true, pinnedBy: uid("layla"), pinnedAt: at(18), unpinnedAt: endedAt });
  const captions: [number, string][] = [[1, "Welcome, everyone! Tonight: three blends and one easy supper."], [3, "First, za'atar: thyme, sumac and toasted sesame."], [19, "Now the sumac — it's sour, so go easy at first."], [38, "Thanks for cooking with us. The replay stays up for 30 days."]];
  await db.insert(liveCaptions).values(captions.map(([m, text]) => ({ eventId: ev!.id, authorId: uid("omar"), text, at: at(m) })));
  const chat: [string, string, number][] = [["noor", "Hello from Dubai!", 2], ["sofia", "Is the za'atar good on eggs?", 6], ["ben", "Ordering the sumac now", 21], ["noor", "Thank you, this was lovely", 39]];
  await db.insert(liveMessages).values(chat.map(([k, body, m]) => ({ eventId: ev!.id, userId: uid(k), body, createdAt: at(m) })));
  await db.insert(livePresence).values(["noor", "sofia", "ben", "maya"].map((k) => ({ eventId: ev!.id, viewerKey: uid(k), seenAt: at(30) })));
  if (prods[0]) await db.insert(liveProductTaps).values(["noor", "sofia"].map((k) => ({ eventId: ev!.id, productId: prods[0]!.id, viewerKey: uid(k), createdAt: at(8) })));
  if (prods[1]) await db.insert(liveProductTaps).values({ eventId: ev!.id, productId: prods[1].id, viewerKey: uid("ben"), createdAt: at(21) });

  const [nVideo] = await db.select().from(videos).where(and(eq(videos.businessId, northwind!.id), eq(videos.status, "published"), eq(videos.moderationStatus, "approved"))).limit(1);
  if (nVideo) {
    await db.insert(adCampaigns).values({
      businessId: northwind!.id, createdBy: uid("jake"), name: "Weekend trail crew", objective: "profile_visits", format: "video", cta: "visit_profile", videoId: nVideo.id,
      currency: "USD", budgetMinor: 6000, startAt: new Date(now + 24 * 60 * MIN), endAt: new Date(now + 15 * 24 * 60 * MIN), countries: ["US", "GB"], minAge: 18,
      interests: ["fitness", "travel"], schedule: { days: [5, 6, 0], startHour: 8, endHour: 20, timeZone: "America/Denver" }, attributionDays: 7,
      estimate: { impressionsMax: 12000, audience: "Fewer than 100", note: "Estimates, not a guarantee." }, launchConfirmedAt: new Date(now - 30 * MIN), status: "in_review",
    });
  }
  log("X5: 1 live shopping replay (pins, captions, chat), 1 builder campaign in review");
}
