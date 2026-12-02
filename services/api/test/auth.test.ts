import { sessions, users } from "@vybe/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cookieFrom, EMAILS, login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.close(); });

const valid = {
  email: "new.person@example.com",
  password: "trail-runner-2026",
  displayName: "New Person",
  handle: "new.person",
  birthDate: "1994-05-05",
  country: "GB",
  acceptTerms: true,
  marketingOptIn: true,
  interests: ["fitness"],
};

describe("registration", () => {
  it("starts the account in the language picked before sign-up, or the country's language", async () => {
    const reg = (over: object) => ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, ...over } });
    const uae = await reg({ email: "lang.ae@example.com", handle: "lang.ae", country: "AE" });
    expect(uae.json().user.locale).toBe("ar");
    const pk = await reg({ email: "lang.pk@example.com", handle: "lang.pk", country: "PK" });
    expect(pk.json().user.locale).toBe("ur");
    const gb = await reg({ email: "lang.gb@example.com", handle: "lang.gb", country: "GB" });
    expect(gb.json().user.locale).toBe("en");
    // A language chosen before signing up wins over the country.
    const picked = await reg({ email: "lang.pick@example.com", handle: "lang.pick", country: "AE", locale: "en" });
    expect(picked.json().user.locale).toBe("en");
    expect((await reg({ email: "lang.bad@example.com", handle: "lang.bad", locale: "fr" })).statusCode).toBe(400);
  });

  it("creates an account, sets an httpOnly session cookie and returns the profile", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: valid });
    expect(res.statusCode).toBe(201);
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const { user } = res.json();
    expect(user).toMatchObject({ email: valid.email, country: "GB", competitionEligibleByAge: true, profile: { handle: "new.person" } });
    expect(user.passwordHash).toBeUndefined();

    const me = await ctx.app.inject({ method: "GET", url: "/api/v1/me", headers: { cookie: cookieFrom(res) } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(valid.email);
  });

  it("stores only a hashed password and a hashed session token", async () => {
    const [u] = await ctx.handle.db.select().from(users).where(eq(users.email, valid.email));
    expect(u!.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(u!.passwordHash).not.toContain(valid.password);
    const [s] = await ctx.handle.db.select().from(sessions).where(eq(sessions.userId, u!.id));
    expect(s!.tokenHash).toHaveLength(43);
  });

  it("rejects duplicate email (case-insensitive) and duplicate handle", async () => {
    const dupEmail = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, email: "NEW.PERSON@example.com", handle: "other.handle" } });
    expect(dupEmail.statusCode).toBe(409);
    const dupHandle = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, email: "x@example.com", handle: "New.Person" } });
    expect(dupHandle.statusCode).toBe(409);
    expect(dupHandle.json().error.details[0].path).toBe("handle");
  });

  it("enforces the country age gate server-side and does not store the applicant", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, email: "kid@example.com", handle: "kid", birthDate: "2015-01-01" } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("age_restricted");
    expect(await ctx.handle.db.select().from(users).where(eq(users.email, "kid@example.com"))).toHaveLength(0);
  });

  it("returns field-level validation errors in the standard envelope", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, email: "bad", password: "short", acceptTerms: false } });
    expect(res.statusCode).toBe(400);
    const { error } = res.json();
    expect(error.code).toBe("validation_failed");
    expect(error.requestId).toBeTruthy();
    expect(error.details.length).toBeGreaterThanOrEqual(3);
  });

  it("rejects unsupported countries", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/register", payload: { ...valid, email: "z@example.com", handle: "zz.zz", country: "ZZ" } });
    expect(res.statusCode).toBe(400);
  });
});

describe("login & logout", () => {
  it("uses a generic error for unknown email and wrong password", async () => {
    const a = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "nobody@example.com", password: "whatever123" } });
    const b = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: EMAILS.sofia, password: "wrong-password-1" } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error.message).toBe(b.json().error.message);
  });

  it("logs in, then logout revokes the session server-side", async () => {
    const { cookie, me } = await login(ctx.app, EMAILS.sofia);
    expect(me.profile.handle).toBe("sofia.eats");
    const out = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/logout", headers: { cookie } });
    expect(out.statusCode).toBe(204);
    const after = await ctx.app.inject({ method: "GET", url: "/api/v1/me", headers: { cookie } });
    expect(after.statusCode).toBe(401);
  });

  it("rejects suspended accounts", async () => {
    await ctx.handle.db.update(users).set({ status: "suspended" }).where(eq(users.email, EMAILS.maya));
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: EMAILS.maya, password: "VybeDemo2026!" } });
    expect(res.statusCode).toBe(403);
    await ctx.handle.db.update(users).set({ status: "active" }).where(eq(users.email, EMAILS.maya));
  });

  it("rejects forged and missing session cookies", async () => {
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/me" })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/me", headers: { cookie: "vybe_session=forged-token" } })).statusCode).toBe(401);
  });

  it("blocks cross-origin state-changing requests", async () => {
    const res = await ctx.app.inject({
      method: "POST", url: "/api/v1/auth/login", headers: { origin: "https://evil.example" },
      payload: { email: EMAILS.sofia, password: "VybeDemo2026!" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rate-limits repeated login attempts", async () => {
    const { buildApp } = await import("../src/app");
    const { loadConfig } = await import("../src/config");
    const strict = await buildApp({ db: ctx.handle.db, config: loadConfig({ NODE_ENV: "test", RATE_LIMIT_AUTH_PER_MIN: "3" }), services: ctx.services });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await strict.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "nobody@example.com", password: "x" } });
      codes.push(r.statusCode);
    }
    await strict.close();
    expect(codes.slice(0, 3).every((c) => c === 401)).toBe(true);
    expect(codes[4]).toBe(429);
  });
});
