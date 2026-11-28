import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * One-click unsubscribe tokens for broadcast emails (no login required, RFC 8058 style).
 * Format: base64url(userId.businessId).hmac — only ever unsubscribes, so a leaked link can't do harm beyond that.
 */
export function unsubscribeToken(secret: string, userId: string, businessId: string) {
  const body = Buffer.from(`${userId}.${businessId}`).toString("base64url");
  return `${body}.${sign(secret, body)}`;
}

export function readUnsubscribeToken(secret: string, token: string): { userId: string; businessId: string } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(secret, body);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const [userId, businessId] = Buffer.from(body, "base64url").toString().split(".");
  const uuid = /^[0-9a-f-]{36}$/i;
  return userId && businessId && uuid.test(userId) && uuid.test(businessId) ? { userId, businessId } : null;
}

function sign(secret: string, body: string) {
  return createHmac("sha256", `unsubscribe:${secret}`).update(body).digest("base64url").slice(0, 32);
}
