import { broadcasts, businesses, notificationDeliveries, notifications, users, type Db } from "@vybe/db";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../../config";
import { broadcastEmail, notificationEmail } from "../../email/templates";
import type { JobHandlers } from "../../lib/jobs";
import { unsubscribeToken } from "../../lib/unsubscribe";
import { tickFulfillment } from "../fulfillment/service";
import type { AppServices } from "../types";
import { sendBroadcast } from "./broadcast-service";

export function buildJobHandlers(db: Db, config: AppConfig, services: AppServices): JobHandlers {
  return {
    /** Send one queued email delivery. Skips anything no longer queued, so retries and duplicates are harmless. */
    "email.notification": {
      async run(job) {
        const deliveryId = String(job.payload.deliveryId);
        const [row] = await db.select({ d: notificationDeliveries, n: notifications, u: users }).from(notificationDeliveries)
          .innerJoin(notifications, eq(notifications.id, notificationDeliveries.notificationId))
          .innerJoin(users, eq(users.id, notificationDeliveries.userId))
          .where(eq(notificationDeliveries.id, deliveryId)).limit(1);
        if (!row || row.d.status !== "queued") return;
        let mail;
        if (row.n.broadcastId) {
          const [b] = await db.select({ b: broadcasts, name: businesses.name }).from(broadcasts).innerJoin(businesses, eq(businesses.id, broadcasts.businessId)).where(eq(broadcasts.id, row.n.broadcastId));
          const token = encodeURIComponent(unsubscribeToken(config.sessionSecret, row.u.id, b!.b.businessId));
          const unsub = `${config.publicWebUrl}/unsubscribe?token=${token}`; // human page (confirm click)
          const oneClick = `${config.publicWebUrl}/api/v1/unsubscribe/one-click?token=${token}`; // mail-client POST (RFC 8058)
          mail = { ...broadcastEmail(config.publicWebUrl, { businessName: b!.name, title: b!.b.title, body: b!.b.body, link: b!.b.link, unsubscribeUrl: unsub }), headers: { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
        } else {
          mail = notificationEmail(config.publicWebUrl, { title: row.n.title, body: row.n.body, link: row.n.link });
        }
        await db.update(notificationDeliveries).set({ attempts: job.attempts }).where(eq(notificationDeliveries.id, deliveryId));
        const res = await services.email.send({ to: row.u.email, subject: mail.subject, text: mail.text, html: mail.html, headers: "headers" in mail ? mail.headers : undefined, tag: row.n.type });
        await db.update(notificationDeliveries).set({ status: "sent", sentAt: new Date(), providerMessageId: res.id, reason: null }).where(eq(notificationDeliveries.id, deliveryId));
      },
      async onFailure(job, err) {
        await db.update(notificationDeliveries).set({ status: "failed", reason: err.message.slice(0, 200), attempts: job.attempts }).where(eq(notificationDeliveries.id, String(job.payload.deliveryId)));
      },
    },
    "broadcast.send": {
      async run(job) { await sendBroadcast(db, String(job.payload.broadcastId)); },
    },
    /** Kept here so every background task can also run through the queue if a deployment prefers that. */
    "fulfillment.tick": { async run() { await tickFulfillment(db); } },
  };
}
