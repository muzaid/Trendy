import { mfaChallenges, sessions, userMfa, users, type Db } from "@vybe/db";
import { decryptJson, encryptJson } from "@vybe/db/crypto";
import { MFA, mfaCodeSchema, mfaLoginSchema } from "@vybe/domain";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type { AppConfig } from "../config";
import { audit } from "../lib/audit";
import { conflict, invalid, unauthenticated } from "../lib/errors";
import { notify } from "../lib/notify";
import { createSession, hashIp, hashToken, requireUser } from "../lib/session";
import { newSignInAlert } from "./account";
import { newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from "../lib/totp";
import { buildMe } from "./me-view";
import type { ModulePlugin } from "./types";

const hashRecovery = (config: AppConfig, code: string) => hashToken(config.sessionSecret, `recovery:${code.toLowerCase()}`);

/** Check a TOTP code (replay-safe) or consume a recovery code. */
export async function verifySecondFactor(db: Db, config: AppConfig, userId: string, code: string, opts: { allowPending?: boolean } = {}) {
  const [m] = await db.select().from(userMfa).where(eq(userMfa.userId, userId)).limit(1);
  if (!m || (!m.enabledAt && !opts.allowPending)) return { ok: false as const };
  const secret = decryptJson<{ secret: string }>(m.secretCiphertext).secret;
  const step = verifyTotp(secret, code.trim(), m.lastStep ?? null);
  if (step != null) {
    // Conditional update: a concurrent request can't reuse the same step.
    const res = await db.update(userMfa).set({ lastStep: step }).where(and(eq(userMfa.userId, userId), sql`coalesce(${userMfa.lastStep}, -1) < ${step}`)).returning({ u: userMfa.userId });
    return res.length ? { ok: true as const, recovery: false } : { ok: false as const };
  }
  if (m.enabledAt && /^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(code.trim())) {
    const h = hashRecovery(config, code.trim());
    if (m.recoveryCodeHashes.includes(h)) {
      await db.update(userMfa).set({ recoveryCodeHashes: m.recoveryCodeHashes.filter((x) => x !== h) }).where(eq(userMfa.userId, userId));
      return { ok: true as const, recovery: true, left: m.recoveryCodeHashes.length - 1 };
    }
  }
  return { ok: false as const };
}

/** First login step for accounts with MFA: a short-lived, single-use challenge instead of a session. */
export async function startMfaChallenge(db: Db, config: AppConfig, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(mfaChallenges).values({ userId, tokenHash: hashToken(config.sessionSecret, `mfa:${token}`), expiresAt: new Date(Date.now() + 5 * 60_000) });
  return token;
}

export const mfaRoutes: ModulePlugin = async (app, { db, config }) => {
  const strict = { rateLimit: { max: Math.min(config.rateLimitAuthPerMin, 10), timeWindow: "1 minute" } };

  app.get("/me/mfa", { schema: { tags: ["mfa"] } }, async (req) => {
    const u = requireUser(req);
    const [m] = await db.select().from(userMfa).where(eq(userMfa.userId, u.id));
    return {
      enabled: !!m?.enabledAt, enabledAt: m?.enabledAt ?? null, recoveryCodesLeft: m?.enabledAt ? m.recoveryCodeHashes.length : 0,
      verifiedRecently: !!u.mfaVerifiedAt && Date.now() - u.mfaVerifiedAt.getTime() < MFA.stepUpMinutes * 60_000,
      requiredForStaff: config.requireStaffMfa && (u.platformRole === "moderator" || u.platformRole === "admin"),
      verifiedForStaff: !!u.mfaVerifiedAt && Date.now() - u.mfaVerifiedAt.getTime() < MFA.staffSessionHours * 3_600_000,
    };
  });

  /** Start enrolment: a new secret (stored encrypted, not active until a code proves the app is set up). */
  app.post("/me/mfa/setup", { config: strict, schema: { tags: ["mfa"] } }, async (req) => {
    const u = requireUser(req);
    const [m] = await db.select().from(userMfa).where(eq(userMfa.userId, u.id));
    if (m?.enabledAt) throw conflict("Your authenticator is already set up.");
    const secret = newTotpSecret();
    const ciphertext = encryptJson({ secret });
    await db.insert(userMfa).values({ userId: u.id, secretCiphertext: ciphertext }).onConflictDoUpdate({ target: userMfa.userId, set: { secretCiphertext: ciphertext, lastStep: null } });
    return { secret, otpauthUrl: otpauthUrl(secret, u.email) };
  });

  app.post("/me/mfa/enable", { config: strict, schema: { tags: ["mfa"], body: mfaCodeSchema } }, async (req) => {
    const u = requireUser(req);
    const [m] = await db.select().from(userMfa).where(eq(userMfa.userId, u.id));
    if (!m) throw conflict("Start setup first.");
    if (m.enabledAt) throw conflict("Your authenticator is already set up.");
    const ok = await verifySecondFactor(db, config, u.id, req.body.code, { allowPending: true });
    if (!ok.ok) throw invalid("That code didn't match. Check your phone's time is correct and try the newest code.", [{ path: "code", message: "Incorrect code" }]);
    const codes = newRecoveryCodes(MFA.recoveryCodes);
    const now = new Date();
    await db.update(userMfa).set({ enabledAt: now, recoveryCodeHashes: codes.map((c) => hashRecovery(config, c)) }).where(eq(userMfa.userId, u.id));
    await db.update(sessions).set({ mfaVerifiedAt: now }).where(eq(sessions.id, u.sessionId));
    await notify(db, [u.id], { type: "security.mfa_enabled", title: "Two-step verification is on", body: "You'll enter a code from your authenticator app when you sign in.", link: "/me/settings", dedupeKey: `mfa-on:${now.getTime()}` });
    await audit(db, req, { action: "account.mfa_enabled", targetType: "user", targetId: u.id });
    return { recoveryCodes: codes };
  });

  /** Step-up: re-confirm with a code before sensitive actions. */
  app.post("/me/mfa/verify", { config: strict, schema: { tags: ["mfa"], body: mfaCodeSchema } }, async (req) => {
    const u = requireUser(req);
    const ok = await verifySecondFactor(db, config, u.id, req.body.code);
    if (!ok.ok) throw invalid("That code didn't match.", [{ path: "code", message: "Incorrect code" }]);
    await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, u.sessionId));
    return { ok: true, recoveryCodesLeft: ok.recovery ? ok.left : undefined };
  });

  app.post("/me/mfa/disable", { config: strict, schema: { tags: ["mfa"], body: mfaCodeSchema } }, async (req) => {
    const u = requireUser(req);
    if (config.requireStaffMfa && (u.platformRole === "moderator" || u.platformRole === "admin")) throw conflict("Staff accounts can't turn off two-step verification.");
    const ok = await verifySecondFactor(db, config, u.id, req.body.code);
    if (!ok.ok) throw invalid("That code didn't match.", [{ path: "code", message: "Incorrect code" }]);
    await db.delete(userMfa).where(eq(userMfa.userId, u.id));
    const now = new Date();
    await notify(db, [u.id], { type: "security.mfa_disabled", title: "Two-step verification was turned off", body: "If this wasn't you, reset your password now.", link: "/me/settings", dedupeKey: `mfa-off:${now.getTime()}` });
    await audit(db, req, { action: "account.mfa_disabled", targetType: "user", targetId: u.id });
    return { ok: true };
  });

  /** Second login step. Five wrong codes burn the challenge. */
  app.post("/auth/mfa", { config: strict, schema: { tags: ["auth"], body: mfaLoginSchema } }, async (req, reply) => {
    const [ch] = await db.select().from(mfaChallenges)
      .where(and(eq(mfaChallenges.tokenHash, hashToken(config.sessionSecret, `mfa:${req.body.challenge}`)), isNull(mfaChallenges.usedAt), gt(mfaChallenges.expiresAt, new Date()))).limit(1);
    if (!ch || ch.attempts >= 5) throw unauthenticated();
    const ok = await verifySecondFactor(db, config, ch.userId, req.body.code);
    if (!ok.ok) {
      await db.update(mfaChallenges).set({ attempts: ch.attempts + 1 }).where(eq(mfaChallenges.id, ch.id));
      throw invalid(ch.attempts + 1 >= 5 ? "Too many wrong codes. Sign in again." : "That code didn't match.", [{ path: "code", message: "Incorrect code" }]);
    }
    const used = await db.update(mfaChallenges).set({ usedAt: new Date() }).where(and(eq(mfaChallenges.id, ch.id), isNull(mfaChallenges.usedAt))).returning();
    if (!used.length) throw unauthenticated();
    const [u] = await db.select().from(users).where(eq(users.id, ch.userId));
    if (!u || u.status === "suspended" || u.status === "deleted") throw unauthenticated();
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
    await newSignInAlert(db, u.id, req.headers["user-agent"], hashIp(config.sessionSecret, req.ip));
    await createSession(db, config, req, reply, u.id, { mfaVerified: true });
    return { user: await buildMe(db, u.id), recoveryCodeUsed: ok.recovery, recoveryCodesLeft: ok.recovery ? ok.left : undefined };
  });
};
