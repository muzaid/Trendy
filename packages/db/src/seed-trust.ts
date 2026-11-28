/**
 * Milestone 7 demo data: reports in the moderation queue, an enforcement under appeal, stories, live events
 * (one live now with chat), and ad campaigns (one delivering, one waiting for review).
 */
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "./client";
import {
  adCampaigns, adDaily, appeals, businesses, comments, competitions, enforcementActions, liveEvents, liveMessages, mediaAssets, moderationCases, products, stories, videos,
} from "./schema";

const H = 3_600_000;

export async function seedTrust(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const now = Date.now();
  const uid = (k: string) => userIds.get(k)!;
  const biz = await db.select().from(businesses);
  const bySlug = (s: string) => biz.find((b) => b.slug === s)!;
  const saffron = bySlug("saffron-and-salt"), northwind = bySlug("northwind-outdoor"), pixel = bySlug("pixel-forge");

  // ── Moderation queue: user reports ──
  const [someVideo] = await db.select().from(videos).where(eq(videos.businessId, bySlug("lumen-skin-lab").id)).limit(1);
  const [someComment] = await db.select().from(comments).where(eq(comments.status, "visible")).orderBy(desc(comments.createdAt)).limit(1);
  if (someVideo) {
    await db.insert(moderationCases).values([
      { targetType: "video", targetId: someVideo.id, reporterId: uid("sofia"), reason: "misleading_competition", details: "Claims guaranteed results — feels like a medical claim.", createdAt: new Date(now - 6 * H) },
      { targetType: "video", targetId: someVideo.id, reporterId: uid("noor"), reason: "scam_or_fraud", createdAt: new Date(now - 3 * H) },
    ]);
  }
  if (someComment) {
    await db.insert(moderationCases).values({ targetType: "comment", targetId: someComment.id, reporterId: uid("ben"), reason: "spam", details: "Repeated promo comment.", createdAt: new Date(now - 2 * H) });
  }
  await db.insert(moderationCases).values({ targetType: "business", targetId: bySlug("karachi-threads").id, reporterId: uid("felix"), reason: "counterfeit", details: "Says handloom but photos look machine-made.", createdAt: new Date(now - 26 * H) });

  // ── An enforcement under appeal (decided by the moderator; the admin can review the appeal) ──
  const [mayaComment] = await db.insert(comments).values({ videoId: someVideo?.id ?? (await db.select().from(videos).limit(1))[0]!.id, userId: uid("maya"), body: "Check my profile for a better deal!!", status: "hidden", createdAt: new Date(now - 50 * H) }).returning();
  const [e] = await db.insert(enforcementActions).values({
    targetType: "comment", targetId: mayaComment!.id, subjectUserId: uid("maya"), action: "remove", policy: "Spam & self-promotion",
    note: "Comments that steer people to other offers count as spam.", strike: true, decidedBy: uid("mod"), decidedAt: new Date(now - 48 * H),
  }).returning();
  await db.insert(moderationCases).values({ targetType: "comment", targetId: mayaComment!.id, reporterId: uid("arjun"), reason: "spam", status: "actioned", decision: "remove", reviewerId: uid("mod"), enforcementId: e!.id, createdAt: new Date(now - 49 * H) });
  await db.insert(appeals).values({ enforcementId: e!.id, appellantUserId: uid("maya"), statement: "I was sharing my own DIY tutorial that uses this product — not selling anything. Please take another look.", createdAt: new Date(now - 20 * H) });

  // ── Stories ──
  const images = async (businessId: string) => db.select().from(mediaAssets).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.kind, "image"), eq(mediaAssets.status, "ready"))).limit(3);
  const [sp] = await db.select().from(products).where(and(eq(products.businessId, saffron.id), eq(products.status, "active"))).limit(1);
  const [spice] = await db.select().from(competitions).where(and(eq(competitions.businessId, saffron.id), eq(competitions.status, "active"))).limit(1);
  const sImgs = await images(saffron.id), nImgs = await images(northwind.id);
  let storyCount = 0;
  const story = async (businessId: string, by: string, assetId: string | undefined, caption: string, sticker: Record<string, unknown> | null, hoursAgo: number) => {
    if (!assetId) return;
    await db.insert(stories).values({ businessId, createdBy: by, mediaAssetId: assetId, caption, sticker, views: 10 + storyCount * 7, createdAt: new Date(now - hoursAgo * H), expiresAt: new Date(now - hoursAgo * H + 24 * H) });
    storyCount++;
  };
  await story(saffron.id, saffron.ownerUserId, sImgs[0]?.id, "Fresh batch just out of the mortar 🌿", sp ? { kind: "product", productId: sp.id } : null, 5);
  await story(saffron.id, saffron.ownerUserId, sImgs[1]?.id, "Two days left to enter the Spice Challenge!", spice ? { kind: "competition", competitionId: spice.id } : null, 2);
  await story(northwind.id, northwind.ownerUserId, nImgs[0]?.id, "Restocked: the 3L shell in every size.", { kind: "link", path: `/b/${northwind.slug}` }, 8);

  // ── Live events ──
  const [live] = await db.insert(liveEvents).values({
    businessId: pixel.id, createdBy: pixel.ownerUserId, title: "Speed-build Friday: a harbour market in 30 minutes", description: "Lena builds live and answers your questions. Ask anything about Harbour Village!",
    status: "live", scheduledAt: new Date(now - 20 * 60_000), startedAt: new Date(now - 15 * 60_000), provider: "mock-live", providerStreamId: "mock-seed", slowModeSeconds: 5, blockedKeywords: ["giveaway"], peakViewers: 42,
    productIds: (await db.select({ id: products.id }).from(products).where(and(eq(products.businessId, pixel.id), eq(products.status, "active"))).limit(2)).map((p) => p.id),
  }).returning();
  if (live!.productIds.length) await db.update(liveEvents).set({ pinnedProductId: live!.productIds[0] }).where(eq(liveEvents.id, live!.id));
  const chat: [string, string, number][] = [["felix", "Love the lighting on those market stalls!", 12], ["arjun", "Will there be a winter map?", 9], ["sofia", "Olá from Brazil 👋", 6], ["felix", "Controller support confirmed? 🎮", 3]];
  for (const [k, body, minsAgo] of chat) await db.insert(liveMessages).values({ eventId: live!.id, userId: uid(k), body, createdAt: new Date(now - minsAgo * 60_000) });
  await db.insert(liveEvents).values([
    { businessId: saffron.id, createdBy: saffron.ownerUserId, title: "Live cook-along: za'atar flatbread", description: "Cook with Omar. Ingredients list on our profile.", scheduledAt: new Date(now + 26 * H), provider: "mock-live", productIds: sp ? [sp.id] : [], pinnedProductId: sp?.id ?? null, competitionId: spice?.id ?? null },
    { businessId: northwind.id, createdBy: northwind.ownerUserId, title: "Trail Story winners Q&A", description: "Meet the winners and see the gear.", status: "ended", scheduledAt: new Date(now - 72 * H), startedAt: new Date(now - 72 * H), endedAt: new Date(now - 71 * H), provider: "mock-live", peakViewers: 128 },
  ]);

  // ── Ads ──
  const [nVideo] = await db.select().from(videos).where(and(eq(videos.businessId, northwind.id), eq(videos.status, "published"), eq(videos.moderationStatus, "approved"))).limit(1);
  const [sVideo] = await db.select().from(videos).where(and(eq(videos.businessId, saffron.id), eq(videos.status, "published"), eq(videos.moderationStatus, "approved"))).limit(1);
  if (nVideo) {
    const [nc] = await db.insert(adCampaigns).values({
      businessId: northwind.id, createdBy: northwind.ownerUserId, name: "Trail shell — winter push", objective: "views", videoId: nVideo.id, currency: "USD", budgetMinor: 10000,
      spentMilli: 1_850_000, impressions: 3700, clicks: 96, startAt: new Date(now - 2 * 24 * H), endAt: new Date(now + 12 * 24 * H), countries: ["US", "GB", "DE"], minAge: 18,
      status: "active", reviewedBy: uid("mod"), reviewedAt: new Date(now - 2 * 24 * H),
    }).returning();
    // Daily delivery rows that add up to the campaign totals (used by Studio charts and billing statements).
    const day = (d: number) => new Date(now - d * 24 * H).toISOString().slice(0, 10);
    await db.insert(adDaily).values([
      { campaignId: nc!.id, day: day(2), impressions: 1400, clicks: 35, spentMilli: 700_000 },
      { campaignId: nc!.id, day: day(1), impressions: 1600, clicks: 41, spentMilli: 800_000 },
      { campaignId: nc!.id, day: day(0), impressions: 700, clicks: 20, spentMilli: 350_000 },
    ]);
  }
  if (sVideo) {
    await db.insert(adCampaigns).values({
      businessId: saffron.id, createdBy: saffron.ownerUserId, name: "Za'atar launch", objective: "product_traffic", videoId: sVideo.id, currency: "AED", budgetMinor: 50000,
      startAt: new Date(now + 24 * H), endAt: new Date(now + 15 * 24 * H), countries: ["AE"], minAge: 18, status: "in_review",
    });
  }
  log(`Seeded the moderation queue (4 reported items, 1 appeal), ${storyCount} stories, 3 live events (1 live now) and 2 ad campaigns.`);
}
