import { consents, notificationDeliveries, notificationPreferences, notifications, pushSubscriptions, users, type Db } from "@vybe/db";
import {
  categoryOf, channelEnabled, quietHoursEnd, resolvePreferences, respectsQuietHours, type Preferences,
} from "@vybe/domain";
import { and, desc, eq, inArray } from "drizzle-orm";
import { enqueue } from "./jobs";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
  dedupeKey: string;
  broadcastId?: string;
  now?: Date;
}

export async function loadPreferences(db: Tx, userIds: string[]) {
  const rows = userIds.length ? await db.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, userIds)) : [];
  const map = new Map<string, Preferences>();
  for (const id of userIds) map.set(id, resolvePreferences(rows.find((r) => r.userId === id)?.prefs as Partial<Preferences> | undefined));
  return map;
}

/** Latest marketing-consent record per user (required for marketing email). */
export async function marketingConsent(db: Tx, userIds: string[]) {
  const rows = userIds.length ? await db.select().from(consents).where(and(inArray(consents.userId, userIds), eq(consents.kind, "marketing"))).orderBy(desc(consents.createdAt)) : [];
  const map = new Map<string, boolean>();
  for (const r of rows) if (!map.has(r.userId)) map.set(r.userId, r.granted);
  return map;
}

/**
 * Preference-aware, idempotent notification emission.
 * 1. One event row per user (unique dedupe key → re-emitting is a no-op).
 * 2. In-app: shown unless the user turned the category off (security & reward notices can't be turned off).
 *    Push: queued for devices the person subscribed, whenever the in-app notice is shown (respecting quiet hours).
 * 3. Email: queued as a job (transactional outbox), delayed to the end of the user's quiet hours except for
 *    security notices; suppressed — with the reason logged — if the user opted out, hasn't verified their email,
 *    or (for business updates) hasn't given marketing consent.
 * Every channel decision is written to notification_deliveries.
 */
export async function notify(db: Tx, userIds: string[], n: NotifyInput) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return [];
  const now = n.now ?? new Date();
  const category = categoryOf(n.type);
  const [prefs, people, marketing, pushUsers] = await Promise.all([
    loadPreferences(db, ids),
    db.select({ id: users.id, emailVerifiedAt: users.emailVerifiedAt, status: users.status }).from(users).where(inArray(users.id, ids)),
    category === "announcements" ? marketingConsent(db, ids) : Promise.resolve(new Map<string, boolean>()),
    db.selectDistinct({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)).then((r) => new Set(r.map((x) => x.userId))),
  ]);
  const created: string[] = [];
  for (const userId of ids) {
    const person = people.find((p) => p.id === userId);
    if (!person || person.status === "deleted") continue;
    const p = prefs.get(userId)!;
    const inApp = channelEnabled(p, category, "in_app");
    const [row] = await db.insert(notifications).values({
      userId, type: n.type, category, title: n.title, body: n.body ?? "", link: n.link ?? null, dedupeKey: n.dedupeKey,
      inAppVisible: inApp, broadcastId: n.broadcastId ?? null, createdAt: now,
    }).onConflictDoNothing().returning({ id: notifications.id });
    if (!row) continue; // already emitted
    created.push(row.id);
    await db.insert(notificationDeliveries).values({ notificationId: row.id, userId, channel: "in_app", status: inApp ? "sent" : "suppressed", reason: inApp ? null : "preference_off", sentAt: inApp ? now : null, createdAt: now });

    // Push follows the in-app setting (and quiet hours) and only goes to devices the person turned it on for.
    if (inApp && pushUsers.has(userId) && person.status === "active") {
      const pushAt = (respectsQuietHours(category) && quietHoursEnd(now, p.quietHours)) || now;
      const [pd] = await db.insert(notificationDeliveries).values({
        notificationId: row.id, userId, channel: "push", status: "queued", reason: pushAt > now ? "quiet_hours" : null, scheduledFor: pushAt, createdAt: now,
      }).returning({ id: notificationDeliveries.id });
      await enqueue(db, "push.notification", { deliveryId: pd!.id }, { runAt: pushAt, dedupeKey: `push:${pd!.id}` });
    }

    let suppress: string | null = null;
    if (!channelEnabled(p, category, "email")) suppress = "preference_off";
    else if (category === "announcements" && !marketing.get(userId)) suppress = "no_marketing_consent";
    else if (!person.emailVerifiedAt && category !== "security") suppress = "email_unverified";
    else if (person.status !== "active" && category !== "security") suppress = "account_inactive";
    if (suppress) {
      await db.insert(notificationDeliveries).values({ notificationId: row.id, userId, channel: "email", status: "suppressed", reason: suppress, createdAt: now });
      continue;
    }
    const runAt = (respectsQuietHours(category) && quietHoursEnd(now, p.quietHours)) || now;
    const [d] = await db.insert(notificationDeliveries).values({
      notificationId: row.id, userId, channel: "email", status: "queued", reason: runAt > now ? "quiet_hours" : null, scheduledFor: runAt, createdAt: now,
    }).returning({ id: notificationDeliveries.id });
    await enqueue(db, "email.notification", { deliveryId: d!.id }, { runAt, dedupeKey: `email:${d!.id}` });
  }
  return created;
}
