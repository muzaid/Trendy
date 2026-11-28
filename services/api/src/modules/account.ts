import { emailTokens, sessions, users, type Db } from "@vybe/db";
import { hashPassword, verifyPassword } from "@vybe/db/password";
import { changePasswordSchema, forgotPasswordSchema, resetPasswordSchema, TOKEN_TTL, verifyEmailSchema } from "@vybe/domain";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import type { AppConfig } from "../config";
import { resetPasswordEmail, verifyEmail } from "../email/templates";
import { audit } from "../lib/audit";
import { conflict, invalid } from "../lib/errors";
import { notify } from "../lib/notify";
import { hashToken, requireUser } from "../lib/session";
import type { AppServices, ModulePlugin } from "./types";

type Purpose = "verify_email" | "reset_password";

/** Create a single-use token (only its HMAC is stored) and invalidate earlier unused ones for the same purpose. */
async function issueToken(db: Db, config: AppConfig, userId: string, purpose: Purpose) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  await db.update(emailTokens).set({ usedAt: now }).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
  await db.insert(emailTokens).values({ userId, purpose, tokenHash: hashToken(config.sessionSecret, token), expiresAt: new Date(now.getTime() + TOKEN_TTL[purpose]) });
  return token;
}

/** Consume a token atomically: valid, unused, unexpired, right purpose. Returns the user id or null. */
async function consumeToken(db: Db, config: AppConfig, token: string, purpose: Purpose) {
  const [row] = await db.update(emailTokens).set({ usedAt: new Date() })
    .where(and(eq(emailTokens.tokenHash, hashToken(config.sessionSecret, token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
    .returning({ userId: emailTokens.userId });
  return row?.userId ?? null;
}

/**
 * Auth emails are sent directly (not queued) so raw tokens are never persisted anywhere — not even in the job table.
 * A send failure is logged; the person can request another email.
 */
export async function sendVerificationEmail(db: Db, config: AppConfig, services: AppServices, user: { id: string; email: string }, log?: (e: unknown) => void) {
  const token = await issueToken(db, config, user.id, "verify_email");
  const mail = verifyEmail(config.publicWebUrl, token);
  await services.email.send({ to: user.email, subject: mail.subject, text: mail.text, html: mail.html, tag: "auth.verify_email" }).catch((e) => log?.(e));
}

export const accountRoutes: ModulePlugin = async (app, { db, config, services }) => {
  const strict = { rateLimit: { max: Math.min(config.rateLimitAuthPerMin, 5), timeWindow: "1 minute" } };

  app.post("/auth/verify-email", { config: strict, schema: { tags: ["auth"], body: verifyEmailSchema } }, async (req) => {
    const userId = await consumeToken(db, config, req.body.token, "verify_email");
    if (!userId) throw invalid("This link has expired or was already used. Sign in and send a new one.");
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(and(eq(users.id, userId), isNull(users.emailVerifiedAt)));
    return { verified: true };
  });

  app.post("/auth/resend-verification", { config: { rateLimit: { max: 3, timeWindow: "15 minutes" } }, schema: { tags: ["auth"] } }, async (req) => {
    const u = requireUser(req);
    const [row] = await db.select({ v: users.emailVerifiedAt }).from(users).where(eq(users.id, u.id));
    if (row?.v) throw conflict("Your email is already confirmed.");
    await sendVerificationEmail(db, config, services, { id: u.id, email: u.email }, (e) => req.log.warn({ err: e }, "verification email failed"));
    return { sent: true };
  });

  /** Always answers the same way, so it can't be used to discover which emails have accounts. */
  app.post("/auth/forgot-password", { config: strict, schema: { tags: ["auth"], body: forgotPasswordSchema } }, async (req, reply) => {
    const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${req.body.email}`).limit(1);
    if (u && u.status === "active") {
      const token = await issueToken(db, config, u.id, "reset_password");
      const mail = resetPasswordEmail(config.publicWebUrl, token);
      await services.email.send({ to: u.email, subject: mail.subject, text: mail.text, html: mail.html, tag: "auth.reset_password" })
        .catch((e) => req.log.warn({ err: e }, "reset email failed"));
    }
    return reply.status(202).send({ message: "If an account exists for that email, we've sent a reset link. It works for 30 minutes." });
  });

  app.post("/auth/reset-password", { config: strict, schema: { tags: ["auth"], body: resetPasswordSchema } }, async (req) => {
    const userId = await consumeToken(db, config, req.body.token, "reset_password");
    if (!userId) throw invalid("This reset link has expired or was already used. Request a new one.");
    const now = new Date();
    // The link proved access to the inbox, so the address counts as verified too.
    await db.update(users).set({ passwordHash: await hashPassword(req.body.password), emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, ${now})` }).where(eq(users.id, userId));
    await db.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
    await notify(db, [userId], { type: "security.password_reset", title: "Your password was reset", body: "You were signed out everywhere. If this wasn't you, reset your password again and contact support.", link: "/me/settings", dedupeKey: `pwreset:${now.getTime()}` });
    return { ok: true };
  });

  app.post("/me/password", { config: strict, schema: { tags: ["me"], body: changePasswordSchema } }, async (req) => {
    const u = requireUser(req);
    const [row] = await db.select().from(users).where(eq(users.id, u.id));
    if (!(await verifyPassword(req.body.currentPassword, row!.passwordHash))) throw invalid("Your current password is incorrect", [{ path: "currentPassword", message: "Incorrect" }]);
    const now = new Date();
    await db.update(users).set({ passwordHash: await hashPassword(req.body.newPassword) }).where(eq(users.id, u.id));
    // Keep this session; sign out every other one.
    await db.update(sessions).set({ revokedAt: now }).where(and(eq(sessions.userId, u.id), ne(sessions.id, u.sessionId), isNull(sessions.revokedAt)));
    await notify(db, [u.id], { type: "security.password_changed", title: "Your password was changed", body: "Other devices were signed out. If this wasn't you, reset your password now.", link: "/me/settings", dedupeKey: `pwchange:${now.getTime()}` });
    await audit(db, req, { action: "account.password_changed", targetType: "user", targetId: u.id });
    return { ok: true };
  });
};

/** Called after a successful login, before the new session is created. */
export async function newSignInAlert(db: Db, userId: string, userAgent: string | undefined, ipHash: string) {
  const prior = await db.select({ ua: sessions.userAgent, ip: sessions.ipHash }).from(sessions).where(eq(sessions.userId, userId)).limit(200);
  if (!prior.length) return; // first sign-in after registering
  const ua = userAgent?.slice(0, 300) ?? null;
  if (prior.some((p) => p.ua === ua && p.ip === ipHash)) return;
  const device = describeAgent(ua);
  const now = new Date();
  await notify(db, [userId], {
    type: "security.new_login", title: "New sign-in to your account", body: `${device} · ${now.toUTCString()}. If this wasn't you, reset your password.`,
    link: "/me/settings", dedupeKey: `login:${ipHash}:${ua ?? ""}`.slice(0, 400),
  });
}

function describeAgent(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "an unknown OS";
  return `${browser} on ${os}`;
}
