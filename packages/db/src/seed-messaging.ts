/**
 * Milestone 6 demo data: business subscriptions (and a suppression list), marketing consent, one sent broadcast with
 * aggregate stats, inbox conversations in every state, and saved replies.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "./client";
import {
  broadcasts, businessFollows, businessMembers, businessSubscriptions, businesses, consents, conversations, messages, notificationDeliveries,
  notifications, savedReplies, users,
} from "./schema";

const H = 3_600_000;
const D = 24 * H;

export async function seedMessaging(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const now = Date.now();
  const biz = await db.select().from(businesses);
  const bySlug = (s: string) => biz.find((b) => b.slug === s)!;
  const uid = (k: string) => userIds.get(k)!;

  // Marketing email consent for a few people (others keep the default "no").
  for (const k of ["noor", "sofia", "ben", "chloe"]) {
    await db.insert(consents).values({ userId: uid(k), kind: "marketing", granted: true, documentVersion: "2026-11" });
  }

  // Subscriptions: most followers opt in to updates; one opted out (suppression list).
  const follows = await db.select().from(businessFollows);
  let subs = 0;
  for (const [i, f] of follows.entries()) {
    if (i % 4 === 3) continue; // follows but hasn't opted in
    const status = i % 9 === 4 ? "unsubscribed" : "subscribed";
    await db.insert(businessSubscriptions).values({ userId: f.userId, businessId: f.businessId, status, source: "seed", createdAt: new Date(now - 20 * D), updatedAt: new Date(now - (status === "unsubscribed" ? 2 : 20) * D) }).onConflictDoNothing();
    subs++;
  }

  // A sent broadcast from Saffron & Salt three days ago, delivered in-app to its adult subscribers.
  const saffron = bySlug("saffron-and-salt");
  const sentAt = new Date(now - 3 * D);
  const [b] = await db.insert(broadcasts).values({
    businessId: saffron.id, createdBy: saffron.ownerUserId, type: "new_product", title: "Our new za'atar blend is here",
    body: "Hand-mixed in small batches with wild thyme, sumac and toasted sesame. Try it on flatbread tonight.", link: "/b/saffron-and-salt",
    audience: { kind: "subscribers", countries: [], languages: [] }, consentBasis: "marketing_opt_in", status: "sent",
    scheduledAt: sentAt, startedAt: sentAt, sentAt, createdAt: new Date(sentAt.getTime() - H),
  }).returning();
  const recipients = await db.select({ userId: businessSubscriptions.userId, birthDate: users.birthDate }).from(businessSubscriptions)
    .innerJoin(users, eq(users.id, businessSubscriptions.userId))
    .where(and(eq(businessSubscriptions.businessId, saffron.id), eq(businessSubscriptions.status, "subscribed")));
  const team = new Set((await db.select({ u: businessMembers.userId }).from(businessMembers).where(eq(businessMembers.businessId, saffron.id))).map((m) => m.u));
  const adult = (bd: string) => new Date(bd).getTime() < now - 18 * 365.25 * D;
  let delivered = 0, opens = 0, clicks = 0;
  for (const [i, r] of recipients.filter((x) => !team.has(x.userId) && adult(x.birthDate)).entries()) {
    const read = i % 2 === 0, clicked = i % 4 === 0;
    const [n] = await db.insert(notifications).values({
      userId: r.userId, type: "broadcast.new_product", category: "announcements", title: `${saffron.name}: ${b!.title}`, body: b!.body, link: b!.link,
      dedupeKey: `broadcast:${b!.id}`, broadcastId: b!.id, createdAt: sentAt, readAt: read ? new Date(sentAt.getTime() + 2 * H) : null, clickedAt: clicked ? new Date(sentAt.getTime() + 2 * H) : null,
    }).returning();
    await db.insert(notificationDeliveries).values({ notificationId: n!.id, userId: r.userId, channel: "in_app", status: "sent", sentAt, createdAt: sentAt });
    await db.insert(notificationDeliveries).values({ notificationId: n!.id, userId: r.userId, channel: "email", status: "suppressed", reason: "preference_off", createdAt: sentAt });
    delivered++; if (read) opens++; if (clicked) clicks++;
  }
  const followers = (await db.select().from(businessFollows).where(eq(businessFollows.businessId, saffron.id))).length;
  await db.update(broadcasts).set({
    eligibleCount: delivered, deliveredCount: delivered, opens, clicks,
    suppressed: { not_subscribed: Math.max(0, followers - recipients.length), ...(recipients.length - delivered > 0 ? { team_member: recipients.length - delivered } : {}) },
  }).where(eq(broadcasts.id, b!.id));

  // Inbox conversations.
  const convo = async (businessSlug: string, userKey: string, status: "request" | "open" | "closed", lines: [side: "user" | "business", text: string, hoursAgo: number][], extra: Partial<typeof conversations.$inferInsert> = {}) => {
    const bz = bySlug(businessSlug);
    const first = lines[0]!, last = lines.at(-1)!;
    const firstReply = lines.find((l) => l[0] === "business");
    const trailingUser = [...lines].reverse().findIndex((l) => l[0] === "business");
    const [c] = await db.insert(conversations).values({
      businessId: bz.id, userId: uid(userKey), status, createdAt: new Date(now - first[2] * H), lastMessageAt: new Date(now - last[2] * H), lastMessageSide: last[0],
      firstResponseAt: firstReply ? new Date(now - firstReply[2] * H) : null,
      userLastReadAt: new Date(now - last[2] * H + (last[0] === "user" ? 0 : -60_000)),
      businessLastReadAt: last[0] === "business" || status === "closed" ? new Date(now - last[2] * H) : null,
      unansweredUserMessages: trailingUser === -1 ? lines.length : trailingUser, ...extra,
    }).returning();
    for (const [side, text, h] of lines) {
      await db.insert(messages).values({ conversationId: c!.id, senderUserId: side === "user" ? uid(userKey) : bz.ownerUserId, side, body: text, createdAt: new Date(now - h * H) });
    }
    return c!;
  };
  await convo("saffron-and-salt", "noor", "open", [
    ["user", "Hi! Does the new za'atar blend contain any nuts? My son has an allergy.", 50],
    ["business", "Hi Noor — no tree nuts or peanuts. It does contain sesame, and it's packed in a kitchen that also handles pistachios.", 48],
    ["user", "Thank you, that's really helpful. Do you ship to Sharjah?", 30],
    ["business", "We do! Delivery is 1–2 days across the UAE.", 29],
  ], { labels: ["allergens"] });
  await convo("saffron-and-salt", "sofia", "request", [["user", "Olá! Are you planning another cooking competition soon? I loved the Spice Challenge.", 5]]);
  await convo("saffron-and-salt", "arjun", "closed", [
    ["user", "Is the restaurant open on public holidays?", 200],
    ["business", "Yes — 12pm to midnight, every day of the year.", 198],
  ], { labels: ["hours"] });
  await convo("northwind-outdoor", "ben", "request", [["user", "Quick question about my Trail Story prize — can I swap the socks for a different size?", 3]]);

  await db.insert(savedReplies).values([
    { businessId: saffron.id, title: "Allergens", body: "Our spice blends contain sesame and are packed in a kitchen that also handles tree nuts. Full ingredients are on each product page.", createdBy: saffron.ownerUserId },
    { businessId: saffron.id, title: "Delivery times", body: "We deliver across the UAE in 1–2 days. International orders ship within 3 business days.", createdBy: saffron.ownerUserId },
  ]);

  log(`Seeded ${subs} business subscriptions, 1 sent broadcast (${delivered} delivered), 4 inbox conversations and 2 saved replies.`);
}
