/**
 * Expansion X2 demo data: opening hours, a bookable service with bookings, a loyalty program with members,
 * a verified review and CRM notes. All fictional. Growth Score history isn't seeded: it's recorded daily from real activity.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "./client";
import {
  bookings, businessHours, businesses, crmContacts, crmFollowUps, crmNotes, ledgerEntries, loyaltyMembers, loyaltyPrograms, loyaltyRedemptions, loyaltyRewards,
  products, productVariants, reviews,
} from "./schema";

const H = 3_600_000;
const D = 24 * H;

/** Next local date (Asia/Dubai, UTC+4, no DST) at `hour`, `daysAhead` days from now, as UTC. */
function dubai(daysAhead: number, hour: number) {
  const now = new Date(Date.now() + 4 * H);
  const day = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead, hour) - 4 * H;
  return new Date(day);
}

export async function seedX2(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const uid = (k: string) => userIds.get(k)!;
  const all = await db.select().from(businesses);
  const saffron = all.find((b) => b.slug === "saffron-and-salt")!;
  const northwind = all.find((b) => b.slug === "northwind-outdoor")!;

  // Opening hours: Saffron & Salt, Mon–Sat 10:00–22:00 (Dubai); closed Sundays.
  await db.insert(businessHours).values([1, 2, 3, 4, 5, 6].map((weekday) => ({ businessId: saffron.id, weekday, opensMinute: 600, closesMinute: 1320 })));

  // The cooking class becomes bookable.
  const [svc] = await db.select().from(products).where(and(eq(products.businessId, saffron.id), eq(products.kind, "service")));
  await db.update(products).set({ bookable: true, bufferMinutes: 30, minNoticeHours: 24, maxAdvanceDays: 60, cancelHours: 48, autoConfirm: false }).where(eq(products.id, svc!.id));
  const [variant] = await db.select().from(productVariants).where(eq(productVariants.productId, svc!.id)).limit(1);

  const base = { businessId: saffron.id, productId: svc!.id, variantId: variant!.id, timeZone: "Asia/Dubai", currency: "AED", priceMinor: variant!.priceMinor };
  const len = (svc!.durationMinutes ?? 150) * 60_000;
  const past = dubai(-6, 18);
  const [done] = await db.insert(bookings).values([
    { ...base, reference: "BK-N00RC1", customerId: uid("noor"), startAt: past, endAt: new Date(past.getTime() + len), status: "completed", completedAt: new Date(past.getTime() + len), customerNote: "Birthday class for my sister." },
  ]).returning();
  const soon = dubai(5, 18), later = dubai(9, 11);
  await db.insert(bookings).values([
    { ...base, reference: "BK-S0F1A2", customerId: uid("sofia"), startAt: soon, endAt: new Date(soon.getTime() + len), status: "confirmed" },
    { ...base, reference: "BK-AYE5H3", customerId: uid("ayesha"), startAt: later, endAt: new Date(later.getTime() + len), status: "requested", customerNote: "Can we make it vegetarian?" },
  ]);

  // Loyalty program for Saffron & Salt.
  await db.insert(loyaltyPrograms).values({
    businessId: saffron.id, name: "Saffron Circle", pointsPerVisit: 10, pointsPerBooking: 50, maxPointsPerIssue: 100, dailyLimitPerMember: 2, birthdayPoints: 25,
    inactivityExpiryDays: 365, tiers: [{ name: "Silver", minLifetimePoints: 100 }, { name: "Gold", minLifetimePoints: 300 }],
    terms: "Earn 10 points per visit (given by our staff at the counter) and 50 points per completed cooking class. Points have no cash value, can't be transferred, and expire after 12 months without activity. Rewards are redeemed in person at Saffron & Salt Kitchen by showing your code; each code works once.",
  });
  const rewards = await db.insert(loyaltyRewards).values([
    { businessId: saffron.id, title: "Free dessert", description: "Any dessert from the menu.", costPoints: 40, validDays: 30 },
    { businessId: saffron.id, title: "Za'atar jar (200 g)", description: "Take home our signature blend.", costPoints: 90, validDays: 60 },
    { businessId: saffron.id, title: "Chef's table seat", description: "One seat at a Thursday chef's table.", costPoints: 250, validDays: 90, minTier: "Silver" },
  ]).returning();
  const [noorM] = await db.insert(loyaltyMembers).values([
    { businessId: saffron.id, userId: uid("noor"), memberCode: "M-N00R7Q4K", birthdayOptIn: true, joinedAt: new Date(Date.now() - 60 * D), lastActivityAt: new Date(Date.now() - 6 * D) },
    { businessId: saffron.id, userId: uid("sofia"), memberCode: "M-S0FPX92W", joinedAt: new Date(Date.now() - 20 * D), lastActivityAt: new Date(Date.now() - 20 * D) },
  ]).returning();
  const pts = (userId: string, amount: number, kind: string, daysAgo: number, key: string, memo?: string) => ({
    ledger: "loyalty_points", accountType: "user", accountId: userId, scopeId: saffron.id, unit: "PTS", amount, kind, memo: memo ?? null,
    referenceType: kind === "booking" ? "booking" : kind === "redeem" ? "loyalty_reward" : "loyalty_issue", idempotencyKey: `seed:${key}`, createdAt: new Date(Date.now() - daysAgo * D),
  });
  await db.insert(ledgerEntries).values([
    pts(uid("noor"), 10, "visit", 55, "noor-v1"), pts(uid("noor"), 10, "visit", 40, "noor-v2"), pts(uid("noor"), 10, "visit", 21, "noor-v3"),
    pts(uid("noor"), 50, "booking", 6, "noor-b1", "Booking BK-N00RC1"), pts(uid("noor"), 10, "visit", 6, "noor-v4"),
    pts(uid("noor"), -40, "redeem", 5, "noor-r1", "Free dessert"),
    pts(uid("sofia"), 10, "visit", 20, "sofia-v1"),
  ]);
  await db.insert(loyaltyRedemptions).values({
    businessId: saffron.id, memberId: noorM!.id, rewardId: rewards[0]!.id, points: 40, code: "RW-DESSERT7", status: "used",
    expiresAt: new Date(Date.now() + 25 * D), usedAt: new Date(Date.now() - 5 * D), createdAt: new Date(Date.now() - 5 * D),
  });

  // A verified review from the completed class, with the business's reply.
  await db.insert(reviews).values({
    businessId: saffron.id, userId: uid("noor"), rating: 5, basisType: "booking", basisId: done!.id, createdAt: new Date(Date.now() - 5 * D),
    body: "Chef Layla was patient and funny, and we left with recipes we've already cooked twice. The za'atar flatbread was the highlight.",
    businessReply: "Thank you Noor — it was a joy to cook with you both. See you at the next class!", repliedAt: new Date(Date.now() - 4 * D),
  });

  // CRM: a note and a follow-up at Northwind; a manual lead at Saffron.
  const [benC] = await db.insert(crmContacts).values({ businessId: northwind.id, userId: uid("ben"), source: "support", stage: "customer", labels: ["returns"], lastInteractionAt: new Date(Date.now() - 22 * H) }).returning();
  await db.insert(crmNotes).values({ contactId: benC!.id, businessId: northwind.id, authorId: uid("jake"), body: "Ordered a Medium Trail Shell, received a Large. Offered a swap with a prepaid label." });
  await db.insert(crmFollowUps).values({ contactId: benC!.id, businessId: northwind.id, assignedTo: uid("jake"), createdBy: uid("jake"), dueAt: new Date(Date.now() + 2 * D), note: "Check the replacement Medium was delivered." });
  await db.insert(crmContacts).values({ businessId: saffron.id, name: "Dubai Food Tours (Hana)", email: "hana@dubaifoodtours.example", stage: "lead", source: "manual", labels: ["partnership"], createdBy: uid("layla") });

  log("Seeded X2: opening hours, 3 bookings, a loyalty program with 2 members, 1 review and CRM records.");
}
