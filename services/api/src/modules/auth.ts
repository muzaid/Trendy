import { consents, countries, userMfa, userProfiles, users } from "@vybe/db";
import { getDummyHash, hashPassword, verifyPassword } from "@vybe/db/password";
import { DomainError, ErrorCode, evaluateAccountAgeGate, getCountry, localeForCountry, loginSchema, registerSchema } from "@vybe/domain";
import { eq, sql } from "drizzle-orm";
import { conflict } from "../lib/errors";
import { createSession, hashIp, requireUser, revokeSession, SESSION_COOKIE } from "../lib/session";
import { newSignInAlert, sendVerificationEmail } from "./account";
import { startMfaChallenge } from "./mfa";
import { buildMe } from "./me-view";
import type { ModulePlugin } from "./types";

const LEGAL_VERSION = "2026-11";

export const authRoutes: ModulePlugin = async (app, { db, config, services }) => {
  const authLimit = { rateLimit: { max: config.rateLimitAuthPerMin, timeWindow: "1 minute" } };

  app.post("/auth/register", { config: authLimit, schema: { tags: ["auth"], body: registerSchema } }, async (req, reply) => {
    const input = req.body;
    const gate = evaluateAccountAgeGate(new Date(`${input.birthDate}T00:00:00Z`), input.country);
    if (!gate.allowed) {
      // The birth date of a rejected applicant is not stored.
      if (gate.reason === "under_min_age") {
        const min = getCountry(input.country)?.minAccountAge ?? 13;
        throw new DomainError(ErrorCode.AGE_RESTRICTED, `You must be at least ${min} to create a VYBE account in your country.`);
      }
      if (gate.reason === "unsupported_country") throw new DomainError(ErrorCode.REGION_UNAVAILABLE, "VYBE is not available in your country yet.");
      throw new DomainError(ErrorCode.VALIDATION, "Enter a valid date of birth", [{ path: "birthDate", message: "Enter a valid date of birth" }]);
    }
    const [country] = await db.select().from(countries).where(eq(countries.code, input.country)).limit(1);
    if (!country?.enabled) throw new DomainError(ErrorCode.REGION_UNAVAILABLE, "VYBE is not available in your country yet.");

    const [emailTaken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${input.email}`).limit(1);
    if (emailTaken) throw conflict("An account with this email already exists. Try logging in instead.", [{ path: "email", message: "Already registered" }]);
    const [handleTaken] = await db.select({ id: userProfiles.userId }).from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${input.handle}`).limit(1);
    if (handleTaken) throw conflict("That handle is taken.", [{ path: "handle", message: "That handle is taken" }]);

    const passwordHash = await hashPassword(input.password);
    const userId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ email: input.email, passwordHash, birthDate: input.birthDate, country: input.country, accountType: input.accountType, locale: input.locale ?? localeForCountry(input.country) })
        .returning({ id: users.id });
      await tx.insert(userProfiles).values({ userId: u!.id, handle: input.handle, displayName: input.displayName, interests: input.interests });
      await tx.insert(consents).values([
        { userId: u!.id, kind: "terms", granted: true, documentVersion: LEGAL_VERSION },
        { userId: u!.id, kind: "privacy", granted: true, documentVersion: LEGAL_VERSION },
        { userId: u!.id, kind: "marketing", granted: input.marketingOptIn, documentVersion: LEGAL_VERSION },
      ]);
      return u!.id;
    });

    await createSession(db, config, req, reply, userId);
    await sendVerificationEmail(db, config, services, { id: userId, email: input.email }, (e) => req.log.warn({ err: e }, "verification email failed"));
    return reply.status(201).send({ user: await buildMe(db, userId) });
  });

  app.post("/auth/login", { config: authLimit, schema: { tags: ["auth"], body: loginSchema } }, async (req, reply) => {
    const { email, password } = req.body;
    const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    // Always run a hash comparison so response time does not reveal whether the email exists.
    const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !ok) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Email or password is incorrect");
    if (user.status === "suspended" || user.status === "deleted") {
      throw new DomainError(ErrorCode.FORBIDDEN, "This account is unavailable. Contact support if you think this is a mistake.");
    }
    // Two-step verification: no session until the authenticator code is checked (POST /auth/mfa).
    const [mfa] = await db.select({ enabledAt: userMfa.enabledAt }).from(userMfa).where(eq(userMfa.userId, user.id)).limit(1);
    if (mfa?.enabledAt) return { mfaRequired: true, challenge: await startMfaChallenge(db, config, user.id) };
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
    await newSignInAlert(db, user.id, req.headers["user-agent"], hashIp(config.sessionSecret, req.ip));
    await createSession(db, config, req, reply, user.id);
    return { user: await buildMe(db, user.id) };
  });

  app.post("/auth/logout", { schema: { tags: ["auth"] } }, async (req, reply) => {
    if (req.user) await revokeSession(db, req.user.sessionId);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.status(204).send();
  });

  app.get("/me", { schema: { tags: ["me"] } }, async (req) => {
    const user = requireUser(req);
    return { user: await buildMe(db, user.id) };
  });
};
