/**
 * Expansion X1 demo data: verification levels, services in the catalog, and support cases.
 * All fictional. Verification rows are labelled as demo reviews.
 */
import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { businessVerifications, businesses, productVariants, products, supportCaseEvents, supportCases } from "./schema";

const DAY = 86_400_000;
const H = 3_600_000;

export async function seedX1(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const now = Date.now();
  const uid = (k: string) => userIds.get(k)!;
  const all = await db.select().from(businesses);
  const bySlug = (s: string) => all.find((b) => b.slug === s)!;
  const saffron = bySlug("saffron-and-salt"), northwind = bySlug("northwind-outdoor"), lumen = bySlug("lumen-skin-lab"), pixel = bySlug("pixel-forge");
  const mod = uid("mod");

  // Contact emails (used by the contact verification check).
  const contacts: [typeof saffron, string][] = [
    [saffron, "hello@saffronandsalt.example"], [northwind, "support@northwindoutdoor.example"], [lumen, "care@lumenskin.example"], [pixel, "studio@pixelforge.example"],
  ];
  for (const [b, email] of contacts) await db.update(businesses).set({ contactEmail: email }).where(eq(businesses.id, b.id));

  // Verification levels. Businesses seeded as "verified" hold a current registration check.
  type Row = typeof businessVerifications.$inferInsert;
  const verified = (businessId: string, level: string, daysAgo: number, validDays: number, method = "manual_document_review"): Row => ({
    businessId, level, status: "verified", method, reviewedBy: method === "email_code" ? null : mod, note: method === "email_code" ? null : "Demo review (seed data).",
    verifiedAt: new Date(now - daysAgo * DAY), reviewedAt: new Date(now - daysAgo * DAY), expiresAt: new Date(now - daysAgo * DAY + validDays * DAY),
    details: method === "email_code" ? { email: "demo" } : { source: "seed" },
  });
  const rows: Row[] = [
    verified(saffron.id, "contact", 200, 365, "email_code"),
    verified(saffron.id, "identity", 190, 730),
    verified(saffron.id, "registration", 190, 365),
    verified(saffron.id, "campaign", 120, 365),
    verified(northwind.id, "contact", 300, 365, "email_code"),
    // Expires in 20 days: shows the renewal prompt.
    verified(northwind.id, "registration", 345, 365),
    verified(pixel.id, "registration", 60, 365),
    // Lumen's registration request waits in the staff queue.
    {
      businessId: lumen.id, level: "registration", status: "pending", method: "manual_document_review", requestedBy: uid("priya"),
      details: { legalName: "Lumen Skin Lab Ltd", registrationNumber: "GB-14592033", registrationCountry: "GB", source: "seed (no document attached)" },
    },
  ];
  await db.insert(businessVerifications).values(rows);

  // A service in the catalog.
  const [svc] = await db.insert(products).values({
    businessId: saffron.id, title: "Private Levantine Cooking Class", currency: "AED", status: "active", kind: "service", durationMinutes: 150,
    serviceLocation: "at_business", tags: ["cooking class", "private event"], categoryId: saffron.categoryId,
    description: "Cook a four-course Levantine menu with Chef Layla in our kitchen. Up to 6 people. Message us to choose a date — online booking is coming soon.",
    minPriceMinor: 120000, maxPriceMinor: 180000,
  }).returning({ id: products.id });
  await db.insert(productVariants).values([
    { productId: svc!.id, businessId: saffron.id, title: "Up to 4 people", sku: "SS-CLASS-4", priceMinor: 120000, position: 0 },
    { productId: svc!.id, businessId: saffron.id, title: "Up to 6 people", sku: "SS-CLASS-6", priceMinor: 180000, position: 1 },
  ]);
  // Products with known fulfilment options.
  await db.update(products).set({ fulfillmentOptions: ["shipping", "pickup"], pickupNote: "Collect from Saffron & Salt, Jumeirah, 10:00–22:00." }).where(eq(products.businessId, saffron.id));
  await db.update(products).set({ fulfillmentOptions: [], pickupNote: null }).where(eq(products.id, svc!.id));
  await db.update(products).set({ fulfillmentOptions: ["shipping"] }).where(eq(products.businessId, northwind.id));

  // Support cases: one waiting for a business, one platform case answered by VYBE.
  const [shell] = await db.select({ id: products.id }).from(products).where(eq(products.title, "Trail Shell 3L Jacket"));
  const [c1] = await db.insert(supportCases).values({
    reference: "VB-TRA1L3", openedBy: uid("ben"), category: "order", subject: "Jacket arrived in the wrong size", status: "awaiting_business",
    responsibility: "business", businessId: northwind.id, linkType: "product", linkId: shell?.id ?? null, priority: 1,
    respondBy: new Date(now + 50 * H), createdAt: new Date(now - 22 * H), updatedAt: new Date(now - 22 * H),
  }).returning();
  await db.insert(supportCaseEvents).values({
    caseId: c1!.id, actorUserId: uid("ben"), actorSide: "user", kind: "message", fromStatus: "new", toStatus: "awaiting_business", createdAt: new Date(now - 22 * H),
    body: "I ordered a Medium Trail Shell from your site and received a Large. I'd like to swap it for a Medium. I still have the tags and packaging.",
  });
  const [c2] = await db.insert(supportCases).values({
    reference: "VB-ACC0K7", openedBy: uid("sofia"), category: "account", subject: "Can't turn on two-step verification", status: "awaiting_customer",
    responsibility: "platform", priority: 2, respondBy: new Date(now + 20 * H), createdAt: new Date(now - 30 * H), updatedAt: new Date(now - 4 * H),
  }).returning();
  await db.insert(supportCaseEvents).values([
    { caseId: c2!.id, actorUserId: uid("sofia"), actorSide: "user", kind: "message", fromStatus: "new", toStatus: "open", createdAt: new Date(now - 30 * H), body: "When I scan the QR code my authenticator app says the code is invalid. I've tried three times." },
    { caseId: c2!.id, actorUserId: mod, actorSide: "staff", kind: "message", fromStatus: "open", toStatus: "awaiting_customer", createdAt: new Date(now - 4 * H), body: "Thanks Sofia. This usually means the phone's clock is out of sync. Could you turn on automatic date and time, then try a fresh code?" },
    { caseId: c2!.id, actorUserId: mod, actorSide: "staff", kind: "internal_note", internal: true, createdAt: new Date(now - 4 * H), body: "Checked server time drift: fine. Likely device clock." },
  ]);

  log("Seeded X1: verification levels, a service, and 2 support cases.");
}
