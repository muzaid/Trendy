import { businessMetricsDaily, productMetricsDaily, viewDedupe, type Db } from "@vybe/db";
import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import type { AnyRequest } from "./session";

export const today = () => new Date().toISOString().slice(0, 10);

/** Privacy-safe viewer identity: user id, or a salted hash of IP + user agent (raw IPs are never stored). */
export function viewerKey(req: AnyRequest, secret: string) {
  if (req.user) return `u:${req.user.id}`;
  return `a:${createHmac("sha256", secret).update(`${req.ip}|${req.headers["user-agent"] ?? ""}`).digest("base64url").slice(0, 22)}`;
}

/** Returns 1 if this viewer hasn't been counted for this target today, else 0. */
export async function markUnique(db: Db, scope: "business" | "product", targetId: string, key: string) {
  const ins = await db.insert(viewDedupe).values({ scope, targetId, viewerKey: key, day: today() }).onConflictDoNothing().returning();
  return ins.length;
}

type BizCol = "profileViews" | "uniqueProfileViewers" | "follows" | "unfollows";
export async function bumpBusiness(db: Db, businessId: string, inc: Partial<Record<BizCol, number>>) {
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(inc)) set[k] = sql`${businessMetricsDaily[k as BizCol]} + ${v}`;
  await db.insert(businessMetricsDaily).values({ businessId, day: today(), ...inc })
    .onConflictDoUpdate({ target: [businessMetricsDaily.businessId, businessMetricsDaily.day], set });
}

type ProdCol = "views" | "uniqueViewers" | "outboundClicks" | "videoTaps";
export async function bumpProduct(db: Db, productId: string, inc: Partial<Record<ProdCol, number>>) {
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(inc)) set[k] = sql`${productMetricsDaily[k as ProdCol]} + ${v}`;
  await db.insert(productMetricsDaily).values({ productId, day: today(), ...inc })
    .onConflictDoUpdate({ target: [productMetricsDaily.productId, productMetricsDaily.day], set });
}
