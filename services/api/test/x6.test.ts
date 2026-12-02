/**
 * Expansion X6 (launch readiness):
 * - privacy: every user-linked column has an export and deletion decision; export and account deletion work;
 * - route security inventory: no route does anything for an anonymous caller unless it's on the reviewed public list,
 *   a regular user can't read another business's Studio or the admin area, and every kill switch hides its routes;
 * - scheduler: the minute ticks run on one instance only; the job table is pruned;
 * - abuse: rate limits on sign-in, account deletion and signed postbacks.
 */
import { businesses, comments, featureFlags, jobs, liveMessages, livePresence, sessions, userProfiles, users, videoLikes } from "@vybe/db";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from "@vybe/domain";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clearFlagCache } from "../src/lib/flags";
import { acquireTickLease, lastTickAt, LEASE_KEY, processRole, pruneJobs } from "../src/lib/scheduler";
import { USER_DATA_MAP, userColumns, VIEWER_KEY_TABLES } from "../src/modules/privacy";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const PW = "VybeDemo2026!";
const CLICK = `vc_${"a".repeat(24)}`;
const E = { layla: "layla@saffronandsalt.example", ben: "ben@example.com", noor: "noor@example.com", maya: "maya@example.com", mod: "trust@vybe.example", admin: "ops@vybe.example" };
const c: Record<string, string> = {};
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
let saffron: string;

beforeAll(async () => {
  ctx = await setup();
  for (const k of ["layla", "ben", "noor", "maya", "mod", "admin"] as const) c[k] = (await login(ctx.app, E[k])).cookie;
  saffron = (await db().select().from(businesses).where(eq(businesses.slug, "saffron-and-salt")))[0]!.id;
}, 120_000);
afterAll(async () => { await ctx?.close(); });

describe("privacy data map", () => {
  it("lists every column that references a user, and nothing else", () => {
    const fks = userColumns();
    const mapped = Object.keys(USER_DATA_MAP).filter((k) => k !== "users.id");
    expect(fks.filter((k) => !mapped.includes(k)), "user columns with no export/deletion decision").toEqual([]);
    expect(mapped.filter((k) => !fks.includes(k)), "map entries that aren't user foreign keys").toEqual([]);
    for (const [k, r] of Object.entries(USER_DATA_MAP)) expect(r.why.length, k).toBeGreaterThan(3);
  });

  it("covers the viewer-keyed counting tables", async () => {
    for (const t of VIEWER_KEY_TABLES) {
      const cols = rows<{ column_name: string }>(await db().execute(sql`select column_name from information_schema.columns where table_name = ${t}`)).map((r) => r.column_name);
      expect(cols, t).toContain("viewer_key");
    }
  });
});

describe("download my data", () => {
  it("needs a signed-in person", async () => {
    expect((await req("GET", "/me/export")).statusCode).toBe(401);
  });

  it("exports the person's records without secrets, as a download", async () => {
    const res = await req("GET", "/me/export", c.ben);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="vybe-data-\d{4}-\d{2}-\d{2}\.json"$/);
    const body = res.json();
    expect(body.format).toBe("vybe-account-export/1");
    expect(body.data.users[0].email).toBe(E.ben);
    expect(body.data.user_profiles[0].handle).toBe("ben.outside");
    expect(body.data.sessions.length).toBeGreaterThan(0);
    const text = res.body;
    for (const secret of ["password_hash", "token_hash", "ip_hash", "secret_ciphertext", "ciphertext"]) expect(text).not.toContain(`"${secret}"`);
    // Only Ben's own rows.
    for (const r of body.data.users) expect(r.id).toBe(body.data.users[0].id);
    const audit = rows<{ n: number }>(await db().execute(sql`select count(*)::int as n from audit_logs where action = 'account.exported'`));
    expect(audit[0]!.n).toBeGreaterThan(0);
  });

  it("doesn't include other customers' records for a business owner", async () => {
    const body = (await req("GET", "/me/export", c.layla)).json();
    expect(body.data.crm_contacts).toBeUndefined();
    expect(body.data.audit_logs).toBeUndefined();
    const emails = JSON.stringify(body.data).match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
    expect(new Set(emails.filter((m) => m !== E.layla && !m.endsWith(".invalid")))).toEqual(new Set());
  });
});

describe("delete my account", () => {
  it("is blocked for business owners and staff, with the reason", async () => {
    const owner = (await req("GET", "/me/deletion", c.layla)).json();
    expect(owner.canDelete).toBe(false);
    expect(owner.blockers.map((b: { code: string }) => b.code)).toContain("business_owner");
    expect(owner.blockers[0].link).toMatch(/^\/studio\//);
    const staff = (await req("GET", "/me/deletion", c.mod)).json();
    expect(staff.blockers.map((b: { code: string }) => b.code)).toContain("staff");
    const res = await req("POST", "/me/delete", c.layla, { password: PW, confirm: "DELETE" });
    expect(res.statusCode).toBe(409);
    expect((await db().select().from(users).where(eq(users.email, E.layla))).length).toBe(1);
  });

  it("needs the password and the typed confirmation", async () => {
    expect((await req("POST", "/me/delete", c.maya, { password: PW, confirm: "delete" })).statusCode).toBe(400);
    const wrong = await req("POST", "/me/delete", c.maya, { password: "not-my-password", confirm: "DELETE" });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.details[0].path).toBe("password");
  });

  it("anonymizes the account, removes personal activity and keeps shared records", async () => {
    const [noor] = await db().select().from(users).where(eq(users.email, E.noor));
    const id = noor!.id;
    // Give Noor some activity to remove.
    const vid = rows<{ id: string }>(await db().execute(sql`select id from videos where status = 'published' and business_id is not null limit 1`))[0]!.id;
    expect((await req("PUT", `/videos/${vid}/like`, c.noor)).statusCode).toBeLessThan(300);
    expect((await req("POST", `/videos/${vid}/comments`, c.noor, { body: "Lovely, thank you!" })).statusCode).toBe(201);
    const check = (await req("GET", "/me/deletion", c.noor)).json();
    expect(check.canDelete).toBe(true);
    expect(check.kept.length).toBeGreaterThan(0);

    const res = await req("POST", "/me/delete", c.noor, { password: PW, confirm: "DELETE" });
    expect(res.statusCode).toBe(200);
    expect(String(res.headers["set-cookie"])).toMatch(/vybe_session=;/);

    const [after] = await db().select().from(users).where(eq(users.id, id));
    expect(after!.status).toBe("deleted");
    expect(after!.email).toBe(`deleted-${id}@deleted.invalid`);
    expect(after!.birthDate).toBe("1900-01-01");
    const [profile] = await db().select().from(userProfiles).where(eq(userProfiles.userId, id));
    expect(profile).toMatchObject({ displayName: "Deleted account", bio: null, avatarUrl: null, interests: [] });
    expect(profile!.handle).toMatch(/^deleted-[0-9a-f]{12}$/);
    expect(await db().select().from(sessions).where(eq(sessions.userId, id))).toHaveLength(0);
    expect(await db().select().from(videoLikes).where(eq(videoLikes.userId, id))).toHaveLength(0);
    for (const cm of await db().select().from(comments).where(eq(comments.userId, id))) expect(cm).toMatchObject({ status: "deleted", body: "" });
    for (const m of await db().select().from(liveMessages).where(eq(liveMessages.userId, id))) expect(m).toMatchObject({ status: "removed", body: "" });
    expect(await db().select().from(livePresence).where(eq(livePresence.viewerKey, id))).toHaveLength(0);

    // The old session and password no longer work; the email can be used for a new account.
    expect((await req("GET", "/me", c.noor)).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: E.noor, password: PW } })).statusCode).toBe(401);
    const audit = rows<{ metadata: Record<string, unknown> }>(await db().execute(sql`select metadata from audit_logs where action = 'account.deleted' and target_id = ${id}`));
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0])).not.toContain(E.noor);
  });
});

describe("scheduler and job queue", () => {
  it("runs each minute's ticks on one instance only", async () => {
    const t0 = new Date("2030-01-01T00:00:00Z");
    // Two instances race for the same minute: exactly one wins.
    const results = await Promise.all([acquireTickLease(db(), t0), acquireTickLease(db(), t0)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await acquireTickLease(db(), new Date(t0.getTime() + 30_000))).toBe(false);
    expect(await acquireTickLease(db(), new Date(t0.getTime() + 60_000))).toBe(true);
    expect((await lastTickAt(db()))!.toISOString()).toBe("2030-01-01T00:01:00.000Z");
    // The lease row is never claimed by the job worker.
    const [lease] = await db().select().from(jobs).where(eq(jobs.dedupeKey, LEASE_KEY));
    expect(lease!.status).toBe("done");
    await db().update(jobs).set({ runAt: new Date() }).where(eq(jobs.dedupeKey, LEASE_KEY));
  });

  it("prunes old finished jobs but keeps recent ones, dead ones for 90 days, and the lease", async () => {
    const old = new Date(Date.now() - 20 * 86_400_000);
    const [a] = await db().insert(jobs).values({ type: "x6.test", payload: {}, status: "done", updatedAt: old }).returning();
    const [b] = await db().insert(jobs).values({ type: "x6.test", payload: {}, status: "done" }).returning();
    const [d] = await db().insert(jobs).values({ type: "x6.test", payload: {}, status: "dead", updatedAt: old }).returning();
    await db().update(jobs).set({ updatedAt: new Date(Date.now() - 400 * 86_400_000) }).where(eq(jobs.dedupeKey, LEASE_KEY));
    await pruneJobs(db());
    const left = (await db().select({ id: jobs.id }).from(jobs)).map((r) => r.id);
    expect(left).not.toContain(a!.id);
    expect(left).toContain(b!.id);
    expect(left).toContain(d!.id);
    expect((await db().select().from(jobs).where(eq(jobs.dedupeKey, LEASE_KEY)))).toHaveLength(1);
  });

  it("validates the process role", () => {
    expect(processRole(undefined)).toBe("all");
    expect(processRole("Worker")).toBe("worker");
    expect(() => processRole("cron")).toThrow(/PROCESS_ROLE/);
  });

  it("reports the scheduler in readiness without failing it", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/v1/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json().checks.scheduler.lastTickSeconds).toEqual(expect.any(Number));
  });
});

/** Routes anyone may call without signing in (reviewed in X6). Adding one here is a security decision. */
const PUBLIC_MUTATIONS = new Set([
  "POST /api/v1/auth/register", "POST /api/v1/auth/login", "POST /api/v1/auth/logout", "POST /api/v1/auth/verify-email", "POST /api/v1/auth/forgot-password",
  "POST /api/v1/auth/reset-password", "POST /api/v1/unsubscribe", "POST /api/v1/unsubscribe/one-click",
  // Counting (deduplicated, rate-limited, no personal data stored for anonymous viewers).
  "POST /api/v1/videos/{id}/views", "POST /api/v1/videos/{id}/shares", "POST /api/v1/videos/{id}/visits", "POST /api/v1/products/{id}/views", "POST /api/v1/products/{id}/outbound",
  "POST /api/v1/businesses/{id}/views", "POST /api/v1/live/{id}/presence", "POST /api/v1/live/{id}/products/{productId}/tap", "POST /api/v1/ads/{id}/click",
  // Server-to-server, authenticated by HMAC signature instead of a session.
  "POST /api/v1/webhooks/carrier", "POST /api/v1/affiliate/postback", "POST /api/v1/ads/conversions",
  // Public translation of public captions (flag-gated, rate-limited).
  "POST /api/v1/translations",
]);
const PUBLIC_GETS_WITHOUT_PARAMS = new Set([
  "/api/v1/health", "/api/v1/categories", "/api/v1/countries", "/api/v1/feed", "/api/v1/search", "/api/v1/trends/hashtags", "/api/v1/competitions",
  "/api/v1/winners", "/api/v1/winners/stats", "/api/v1/stories", "/api/v1/live", "/api/v1/ads/library", "/api/v1/flags", "/api/v1/layout", "/api/v1/push/config", "/api/v1/locales", "/api/v1/trends",
  "/api/v1/cities", "/api/v1/creators", "/api/v1/briefs", "/api/v1/affiliate-offers", "/api/v1/chains", "/api/v1/communities", "/api/v1/champions",
  "/api/v1/dev/mail", // development only: not registered in production
]);
const PUBLIC_BUSINESS_READS = new Set(["videos", "products", "loyalty/public", "reviews", "communities", "achievements"]);

const ID_TABLE: Record<string, string> = {
  products: "products", competitions: "competitions", entries: "competition_entries", fulfillment: "fulfillment_cases", stories: "stories", live: "live_events",
  ads: "ad_campaigns", bookings: "bookings", rewards: "loyalty_rewards", redemptions: "loyalty_redemptions", reviews: "reviews", briefs: "sponsorship_briefs",
  applications: "creator_applications", collaborations: "collaborations", "affiliate-offers": "affiliate_offers", "affiliate-links": "affiliate_links",
  communities: "communities", broadcasts: "broadcasts", "saved-replies": "saved_replies", videos: "videos", businesses: "businesses", conversations: "conversations",
  cases: "support_cases", deliverableId: "collaboration_deliverables", productId: "products", userId: "users", chains: "challenge_chains", comments: "comments",
  "community-posts": "community_posts", "chain-invitations": "chain_invitations", disqualifications: "competition_disqualifications", appeals: "appeals",
};

describe("route security inventory", () => {
  const routes = () => {
    const spec = ctx.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    return Object.entries(spec.paths).flatMap(([p, ms]) => Object.keys(ms).map((m) => ({ method: m.toUpperCase() as Method, path: p })));
  };

  it("has no anonymous writes outside the reviewed public list, even when input validation is bypassed", async () => {
    // A second app whose validator accepts anything: requests reach the handlers, so each must check the caller itself.
    const raw = await setup({ auditSkipValidation: true });
    try {
      const ids: Record<string, string> = {};
      for (const [k, t] of Object.entries(ID_TABLE)) {
        const r = rows<{ id: string }>(await raw.handle.db.execute(sql.raw(`select id::text as id from ${t} limit 1`)));
        if (r[0]) ids[k] = r[0].id;
      }
      const problems: string[] = [];
      let checked = 0;
      for (const { method, path } of routes()) {
        if (method === "GET") continue;
        const segs = path.split("/");
        const url = segs.map((s, i) => (/^\{\w+\}$/.test(s) ? ids[s.slice(1, -1)] ?? ids[segs[i - 1]!] ?? randomUUID() : s)).join("/");
        const res = await raw.app.inject({ method, url, ...(method !== "DELETE" ? { payload: {} } : {}) });
        checked++;
        if (PUBLIC_MUTATIONS.has(`${method} ${path}`)) continue;
        if (![401, 403, 404].includes(res.statusCode)) problems.push(`${res.statusCode} ${method} ${path}`);
      }
      expect(problems).toEqual([]);
      expect(checked).toBeGreaterThan(200);
    } finally { await raw.close(); }
  }, 240_000);

  it("only serves reviewed public lists to anonymous visitors", async () => {
    const open: string[] = [];
    for (const { method, path } of routes()) {
      if (method !== "GET" || path.includes("{")) continue;
      const res = await ctx.app.inject({ method, url: path });
      if (res.statusCode < 300 && !PUBLIC_GETS_WITHOUT_PARAMS.has(path)) open.push(path);
    }
    expect(open).toEqual([]);
  });

  it("hides another business's Studio and the admin area from a regular user", async () => {
    const leaks: string[] = [];
    for (const { method, path } of routes()) {
      if (method !== "GET" || !/^\/api\/v1\/(businesses\/\{id\}|admin)/.test(path)) continue;
      const rest = path.replace("/api/v1/businesses/{id}/", "");
      if (path.startsWith("/api/v1/businesses/{id}/") && PUBLIC_BUSINESS_READS.has(rest)) continue;
      const url = path.replace("{id}", saffron).replace(/\{[^}]+\}/g, randomUUID());
      const res = await ctx.app.inject({ method, url, headers: { cookie: c.ben } });
      if (res.statusCode < 400) leaks.push(`${res.statusCode} ${path}`);
    }
    expect(leaks).toEqual([]);
  });
});

/** One read per feature: with the flag off it must behave as if it doesn't exist (404). */
const KILL_SWITCH: Partial<Record<FeatureFlagKey, (ids: { biz: string; live: string; community: string }) => string>> = {
  support_center: () => "/support/cases",
  verification_levels: ({ biz }) => `/businesses/${biz}/verification`,
  crm: ({ biz }) => `/businesses/${biz}/customers`,
  loyalty: ({ biz }) => `/businesses/${biz}/loyalty`,
  growth_score: ({ biz }) => `/businesses/${biz}/growth-score`,
  reviews: ({ biz }) => `/businesses/${biz}/reviews`,
  trend_radar: () => "/trends",
  creators: () => "/creators",
  affiliates: () => "/affiliate-offers",
  earnings: () => "/me/earnings",
  achievements: () => "/me/achievements",
  champions: () => "/champions",
  challenge_chains: () => "/chains",
  communities: () => "/communities",
  smart_campaigns: ({ biz }) => `/businesses/${biz}/campaign-builder`,
  conversion_tracking: ({ biz }) => `/businesses/${biz}/conversions`,
  live_shopping: ({ live }) => `/live/${live}/replay`,
};

describe("kill switches", () => {
  it("each switched-off feature's routes answer 404, and come back when switched on", async () => {
    const one = async (q: string) => rows<{ id: string }>(await db().execute(sql.raw(q)))[0]!.id;
    const ids = {
      biz: saffron,
      live: await one(`select id::text as id from live_events where business_id = '${saffron}' and replay_enabled = true limit 1`),
      community: await one(`select id::text as id from communities limit 1`),
    };
    const failures: string[] = [];
    for (const [flag, path] of Object.entries(KILL_SWITCH) as [FeatureFlagKey, (i: typeof ids) => string][]) {
      const url = path(ids);
      const on = await req("GET", url, c.layla);
      await db().insert(featureFlags).values({ key: flag, state: "off", percentage: 0, reason: "X6 kill-switch test" })
        .onConflictDoUpdate({ target: featureFlags.key, set: { state: "off" } });
      clearFlagCache();
      const off = await req("GET", url, c.layla);
      await db().delete(featureFlags).where(eq(featureFlags.key, flag));
      clearFlagCache();
      const back = await req("GET", url, c.layla);
      if (on.statusCode !== 200 || off.statusCode !== 404 || back.statusCode !== 200) failures.push(`${flag} ${url}: on ${on.statusCode}, off ${off.statusCode}, back ${back.statusCode}`);
    }
    expect(failures).toEqual([]);
    // Every flag is covered here or is client-only/write-only (documented in docs/expansion/x6-report.md).
    const untested = FEATURE_FLAG_KEYS.filter((k) => !(k in KILL_SWITCH));
    expect(untested.sort()).toEqual(["bookings", "business_passport", "competition_formats", "content_translation", "feed_controls", "interface_languages", "local_discovery", "prize_vault", "service_catalog"].sort());
  });
});

describe("abuse limits", () => {
  it("limits password guessing on sign-in", async () => {
    const strict = await setup({ env: { RATE_LIMIT_AUTH_PER_MIN: "5" } });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) codes.push((await strict.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: E.ben, password: `wrong-${i}` } })).statusCode);
      expect(codes.slice(0, 5).every((s) => s === 401)).toBe(true);
      expect(codes.slice(5)).toEqual([429, 429]);
    } finally { await strict.close(); }
  }, 120_000);

  it("limits account-deletion attempts", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await req("POST", "/me/delete", c.ben, { password: `wrong-${i}`, confirm: "DELETE" })).statusCode);
    expect(codes).toContain(429);
    expect(codes.filter((s) => s === 400).length).toBeLessThanOrEqual(5);
  });

  it("refuses unsigned or badly signed postbacks", async () => {
    const body = { orderRef: "X6-1", event: "purchase", amountMinor: 1000, currency: "USD", clickId: CLICK, occurredAt: new Date().toISOString() };
    expect((await ctx.app.inject({ method: "POST", url: "/api/v1/ads/conversions", payload: body })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "POST", url: "/api/v1/ads/conversions", payload: body, headers: { "x-vybe-business": saffron, "x-vybe-signature": "0".repeat(64) } })).statusCode).toBe(403);
  });

  it("caps request bodies at 1 MB", async () => {
    const res = await ctx.app.inject({ method: "POST", url: "/api/v1/auth/login", payload: JSON.stringify({ email: "x".repeat(1_100_000), password: "x" }), headers: { "content-type": "application/json" } });
    expect(res.statusCode).toBe(413);
  });
});


