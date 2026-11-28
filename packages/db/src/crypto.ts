import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for sensitive fulfilment data (addresses, phone numbers, issued codes).
 * Key: FULFILLMENT_DATA_KEY (64 hex chars) — required in production. Development uses a fixed,
 * clearly-insecure key so local seeds and the API agree. Format: v1.<iv>.<tag>.<ciphertext> (base64url).
 */
const DEV_KEY = createHash("sha256").update("vybe-dev-only-fulfillment-key").digest();

export function dataKey(): Buffer {
  const hex = process.env.FULFILLMENT_DATA_KEY?.trim();
  if (hex) {
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("FULFILLMENT_DATA_KEY must be 64 hex characters");
    return Buffer.from(hex, "hex");
  }
  if (process.env.NODE_ENV === "production") throw new Error("FULFILLMENT_DATA_KEY is required in production");
  return DEV_KEY;
}

export function encryptJson(value: unknown, key = dataKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptJson<T>(payload: string, key = dataKey()): T {
  const [v, iv, tag, ct] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unsupported ciphertext");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8")) as T;
}
