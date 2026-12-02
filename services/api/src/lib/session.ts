import { businessMembers, businesses, sessions, userMfa, userProfiles, users, type Db } from "@vybe/db";
import { effectivePermissions, type BusinessPermission, type BusinessRole, type PermissionOverrides } from "@vybe/domain";
import { and, eq, gt, isNull } from "drizzle-orm";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "../config";
import { forbidden, notFound, unauthenticated } from "./errors";

export const SESSION_COOKIE = "vybe_session";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRequest = FastifyRequest<any, any, any, any, any>;

export interface SessionUser {
  id: string;
  sessionId: string;
  email: string;
  country: string;
  birthDate: string;
  platformRole: "user" | "moderator" | "admin";
  accountType: "personal" | "business";
  status: string;
  handle: string;
  displayName: string;
  mfaEnabled: boolean;
  mfaVerifiedAt: Date | null;
}

export function hashToken(secret: string, token: string) {
  return createHmac("sha256", secret).update(token).digest("base64url");
}

export function hashIp(secret: string, ip: string) {
  return createHash("sha256").update(`${secret}:${ip}`).digest("base64url").slice(0, 22);
}

export async function createSession(db: Db, config: AppConfig, req: AnyRequest, reply: FastifyReply, userId: string, opts: { mfaVerified?: boolean } = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + config.sessionTtlDays * 86_400_000);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashToken(config.sessionSecret, token),
    userAgent: req.headers["user-agent"]?.slice(0, 300) ?? null,
    ipHash: hashIp(config.sessionSecret, req.ip),
    expiresAt,
    mfaVerifiedAt: opts.mfaVerified ? new Date() : null,
  });
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    path: "/",
    expires: expiresAt,
  });
}

export async function resolveSession(db: Db, config: AppConfig, token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 100) return null;
  const rows = await db
    .select({
      sessionId: sessions.id,
      id: users.id,
      email: users.email,
      country: users.country,
      birthDate: users.birthDate,
      platformRole: users.platformRole,
      accountType: users.accountType,
      status: users.status,
      handle: userProfiles.handle,
      displayName: userProfiles.displayName,
      mfaVerifiedAt: sessions.mfaVerifiedAt,
      mfaEnabledAt: userMfa.enabledAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(userMfa, eq(userMfa.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(config.sessionSecret, token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (!row || row.status === "suspended" || row.status === "deleted") return null;
  const { mfaEnabledAt, ...rest } = row;
  return { ...rest, accountType: rest.accountType === "business" ? "business" : "personal", mfaEnabled: !!mfaEnabledAt };
}

export async function revokeSession(db: Db, sessionId: string) {
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId));
}

export function requireUser(req: AnyRequest): SessionUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

export interface BusinessAccess {
  businessId: string;
  memberId: string;
  role: BusinessRole;
  permissions: Set<BusinessPermission>;
  business: typeof businesses.$inferSelect;
}

/**
 * Tenant guard. Loads the caller's ACTIVE membership for `businessId`.
 * - Not a member (or business missing/closed) → 404, so business-private resources don't leak existence.
 * - Member without `permission` → 403.
 */
export async function requireBusinessAccess(
  db: Db,
  req: AnyRequest,
  businessId: string,
  permission?: BusinessPermission,
): Promise<BusinessAccess> {
  const user = requireUser(req);
  const rows = await db
    .select({ member: businessMembers, business: businesses })
    .from(businessMembers)
    .innerJoin(businesses, eq(businesses.id, businessMembers.businessId))
    .where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active")))
    .limit(1);
  const row = rows[0];
  if (!row || row.business.status === "closed") throw notFound("Business");
  const permissions = effectivePermissions(row.member.role, row.member.permissionOverrides as PermissionOverrides | null);
  if (row.business.status === "suspended") {
    // Suspended businesses keep read-only analytics/audit access for appeals; nothing else.
    for (const p of [...permissions]) if (p !== "analytics.view" && p !== "audit.view") permissions.delete(p);
  }
  if (permission && !permissions.has(permission)) throw forbidden();
  return { businessId, memberId: row.member.id, role: row.member.role, permissions, business: row.business };
}

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

/** Entering competitions, voting and liking entries are for personal accounts; business accounts run competitions instead. */
export function requirePersonalAccount(req: AnyRequest, what: string): SessionUser {
  const user = requireUser(req);
  if (user.accountType === "business") throw forbidden(`Business accounts can't ${what}. Use a personal account for that.`);
  return user;
}
