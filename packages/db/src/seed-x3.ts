/**
 * Expansion X3 demo data: business cities, creator profiles, a sponsorship brief with an application,
 * an active collaboration, and an affiliate offer with a creator code and one reported sale. All fictional.
 * No postback secret is seeded: businesses create it in Studio (it's shown once).
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "./client";
import {
  affiliateConversions, affiliateLinks, affiliateOffers, businesses, collaborationDeliverables, collaborations, creatorApplications, creatorProfiles, ledgerEntries,
  products, sponsorshipBriefs, videos,
} from "./schema";

const D = 86_400_000;

export async function seedX3(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const uid = (k: string) => userIds.get(k)!;
  const all = await db.select().from(businesses);
  const by = (s: string) => all.find((b) => b.slug === s)!;
  const cities: [string, string][] = [["saffron-and-salt", "ae-dubai"], ["northwind-outdoor", "us-denver"], ["lumen-skin-lab", "gb-london"], ["karachi-threads", "pk-karachi"], ["pixel-forge", "de-berlin"]];
  for (const [slug, city] of cities) await db.update(businesses).set({ city }).where(eq(businesses.id, by(slug).id));

  const ownVideos = async (k: string) => (await db.select({ id: videos.id }).from(videos).where(and(eq(videos.ownerUserId, uid(k)), eq(videos.status, "published"), eq(videos.visibility, "public"))).limit(3)).map((v) => v.id);
  await db.insert(creatorProfiles).values([
    { userId: uid("sofia"), headline: "Street-food hunter turning quick bites into 30-second stories", categories: ["food-drink", "travel"], city: "br-sao-paulo", country: "BR", availability: "open", ratesNote: "From BRL 800 per video", portfolioVideoIds: await ownVideos("sofia"), shareAudienceMetrics: true },
    { userId: uid("arjun"), headline: "Runner and honest gear reviewer — I test everything on real trails", categories: ["fitness", "tech"], city: "in-mumbai", country: "IN", availability: "limited", ratesNote: "Affiliate partnerships preferred", portfolioVideoIds: await ownVideos("arjun"), shareAudienceMetrics: true },
    { userId: uid("noor"), headline: "Home cook sharing Levantine recipes and weekend market finds", categories: ["food-drink", "home"], city: "ae-dubai", country: "AE", availability: "open", portfolioVideoIds: await ownVideos("noor") },
  ]);

  const saffron = by("saffron-and-salt"), northwind = by("northwind-outdoor");
  const [brief] = await db.insert(sponsorshipBriefs).values({
    businessId: saffron.id, createdBy: uid("layla"), title: "Winter menu tasting videos", currency: "AED", feeMinMinor: 50000, feeMaxMinor: 150000,
    description: "We're launching a winter menu with five new mezze. We'd love short, honest tasting videos filmed in our Jumeirah kitchen with Chef Layla.",
    deliverables: "1–2 videos, 30–60 seconds, posted on your VYBE account and marked as a paid partnership.",
    categories: ["food-drink"], countries: ["AE"], usageRights: "We may share your videos on our VYBE profile for 6 months, credited to you.",
    applyBy: new Date(Date.now() + 14 * D),
  }).returning();
  await db.insert(creatorApplications).values({ briefId: brief!.id, creatorId: uid("noor"), proposedFeeMinor: 90000, pitch: "I cook Levantine food at home every week and my audience is mostly Dubai families — I'd film the mezze being made and our first bites, unscripted." });

  const [collab] = await db.insert(collaborations).values({
    reference: "CO-SPCE01", businessId: saffron.id, creatorId: uid("sofia"), title: "Spice Challenge kickoff video", currency: "AED", feeMinor: 120000,
    brief: "A fun 45-second video announcing The Spice Challenge, showing a za'atar dish and inviting viewers to enter.",
    usageRights: "Shared on Saffron & Salt's VYBE profile until the challenge ends, credited to Sofia.", status: "active", termsAcceptedAt: new Date(Date.now() - 2 * D),
    dueAt: new Date(Date.now() + 5 * D), createdBy: uid("layla"),
  }).returning();
  await db.insert(collaborationDeliverables).values([
    { collaborationId: collab!.id, description: "45-second kickoff video, marked “Paid partnership”", position: 0 },
  ]);

  const [shell] = await db.select().from(products).where(eq(products.title, "Trail Shell 3L Jacket"));
  const [offer] = await db.insert(affiliateOffers).values({
    businessId: northwind.id, title: "Trail Shell 3L — 10% for creators", commissionBps: 1000, attributionDays: 30, holdDays: 30, productIds: shell ? [shell.id] : [],
    description: "Earn 10% on every Trail Shell sold through your code.",
    terms: "Commission is 10% of the order total before tax and shipping. Orders refunded within 30 days don't earn commission. Commission is confirmed 30 days after the order.",
  }).returning();
  const [link] = await db.insert(affiliateLinks).values({ offerId: offer!.id, businessId: northwind.id, creatorId: uid("arjun"), code: "ARJUNMOV-7K2Q", status: "approved", clicks: 46 }).returning();
  const [conv] = await db.insert(affiliateConversions).values({
    linkId: link!.id, businessId: northwind.id, orderRef: "NW-100231", event: "purchase", amountMinor: 24900, currency: "USD", commissionMinor: 2490,
    availableAt: new Date(Date.now() + 26 * D), createdAt: new Date(Date.now() - 4 * D),
  }).returning();
  await db.insert(ledgerEntries).values({
    ledger: "creator_earnings", accountType: "user", accountId: uid("arjun"), scopeId: northwind.id, unit: "USD", amount: 2490, bucket: "pending",
    kind: "affiliate_commission", referenceType: "affiliate_conversion", referenceId: conv!.id, memo: "Order NW-100231", idempotencyKey: `aff:${conv!.id}:earn`, createdAt: new Date(Date.now() - 4 * D),
  });

  log("Seeded X3: business cities, 3 creators, a brief with an application, a collaboration, and an affiliate offer with a sale.");
}
