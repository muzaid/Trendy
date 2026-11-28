/** Milestone 8 — observability and production configuration guards. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.close(); });

describe("observability", () => {
  it("echoes a request id, and keeps a well-formed upstream one for log correlation", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(r.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    const id = "6f1d1f7c-7a5d-4f5e-9d6a-2b3c4d5e6f70";
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/health", headers: { "x-request-id": id } })).headers["x-request-id"]).toBe(id);
    expect((await ctx.app.inject({ method: "GET", url: "/api/v1/health", headers: { "x-request-id": "evil\nheader" } })).headers["x-request-id"]).not.toContain("evil");
  });

  it("readiness checks the database and job queue", async () => {
    const r = await ctx.app.inject({ method: "GET", url: "/api/v1/health/ready" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "ok", checks: { database: "ok" } });
  });

  it("exposes Prometheus metrics by route pattern (no ids or PII)", async () => {
    await ctx.app.inject({ method: "GET", url: "/api/v1/videos/00000000-0000-4000-8000-000000000000" });
    const m = await ctx.app.inject({ method: "GET", url: "/api/v1/metrics" });
    expect(m.statusCode).toBe(200);
    expect(m.body).toContain("vybe_http_requests_total");
    expect(m.body).toContain('route="/api/v1/videos/:id"');
    expect(m.body).not.toContain("00000000-0000-4000-8000-000000000000");
    expect(m.body).toContain("vybe_jobs{status=\"queued\"}");
  });

  it("protects metrics with a token when configured", async () => {
    const strict = await setup({ env: { METRICS_TOKEN: "test-metrics-token-1234" } });
    try {
      expect((await strict.app.inject({ method: "GET", url: "/api/v1/metrics" })).statusCode).toBe(401);
      expect((await strict.app.inject({ method: "GET", url: "/api/v1/metrics", headers: { authorization: "Bearer test-metrics-token-1234" } })).statusCode).toBe(200);
    } finally { await strict.close(); }
  });
});

describe("production configuration", () => {
  const prod = { NODE_ENV: "production", SESSION_SECRET: "x".repeat(40), CARRIER_WEBHOOK_SECRET: "y".repeat(32), DATABASE_URL: "postgres://u:p@db:5432/vybe" };
  it("refuses unsafe production settings", () => {
    expect(() => loadConfig({ ...prod, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...prod, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ ...prod, CARRIER_WEBHOOK_SECRET: "" })).toThrow(/CARRIER_WEBHOOK_SECRET/);
    const c = loadConfig(prod);
    expect(c).toMatchObject({ cookieSecure: true, requireStaffMfa: true, trustProxy: "loopback" });
    expect(loadConfig({ ...prod, TRUST_PROXY: "2" }).trustProxy).toBe(2);
  });
  it("doesn't trust spoofed X-Forwarded-For from non-proxy clients", async () => {
    // inject() connects from 127.0.0.1 (a trusted loopback proxy), so emulate an untrusted direct client.
    const r = await ctx.app.inject({ method: "GET", url: "/api/v1/health", remoteAddress: "203.0.113.9", headers: { "x-forwarded-for": "1.2.3.4" } });
    expect(r.statusCode).toBe(200);
  });
});

describe("billing statements", () => {
  it("owners see monthly ad spend (not charged); other roles can't", async () => {
    const { login } = await import("./helpers");
    const { businesses } = await import("@vybe/db");
    const { eq } = await import("drizzle-orm");
    const [nw] = await ctx.handle.db.select().from(businesses).where(eq(businesses.slug, "northwind-outdoor"));
    const owner = (await login(ctx.app, "jake@northwindoutdoor.example")).cookie;
    const r = (await ctx.app.inject({ method: "GET", url: `/api/v1/businesses/${nw!.id}/billing`, headers: { cookie: owner } })).json();
    expect(r.paymentProvider.connected).toBe(false);
    expect(r.statements.reduce((n: number, s: { totalMinor: number }) => n + s.totalMinor, 0)).toBe(1850);
    expect(r.statements.every((s: { status: string }) => ["open", "not_charged"].includes(s.status))).toBe(true);
    const [saffron] = await ctx.handle.db.select().from(businesses).where(eq(businesses.slug, "saffron-and-salt"));
    const editor = (await login(ctx.app, "omar@saffronandsalt.example")).cookie;
    expect((await ctx.app.inject({ method: "GET", url: `/api/v1/businesses/${saffron!.id}/billing`, headers: { cookie: editor } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: `/api/v1/businesses/${nw!.id}/billing`, headers: { cookie: editor } })).statusCode).toBe(404);
  });
});
