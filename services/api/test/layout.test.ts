/**
 * Admin-ordered business profile tabs: public read, admin-only write with a reason, validated and audited.
 */
import { auditLogs } from "@vybe/db";
import { BUSINESS_PROFILE_TAB_KEYS, normalizeTabOrder } from "@vybe/domain";
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
const c: Record<string, string> = {};
type Method = "GET" | "PUT";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, payload });

beforeAll(async () => {
  ctx = await setup();
  for (const [k, e] of Object.entries({ ben: "ben@example.com", mod: "trust@vybe.example", admin: "ops@vybe.example" })) c[k] = (await login(ctx.app, e)).cookie;
});
afterAll(async () => { await ctx.close(); });

describe("business profile tab order", () => {
  it("defaults to the code order, with Competitions third", async () => {
    const r = await req("GET", "/layout");
    expect(r.statusCode).toBe(200);
    expect(r.json().businessProfileTabs).toEqual(["videos", "about", "competitions", "shop", "live", "reviews"]);
  });

  it("only admins change it, with a reason; everyone sees the new order", async () => {
    const order = ["shop", "videos", "competitions", "about", "live", "reviews"];
    expect((await req("PUT", "/admin/layout/businessProfileTabs", undefined, { order, reason: "Shop first" })).statusCode).toBe(401);
    expect((await req("PUT", "/admin/layout/businessProfileTabs", c.ben, { order, reason: "Shop first" })).statusCode).toBe(404);
    expect((await req("PUT", "/admin/layout/businessProfileTabs", c.mod, { order, reason: "Shop first" })).statusCode).toBe(403);
    expect((await req("PUT", "/admin/layout/businessProfileTabs", c.admin, { order, reason: "" })).statusCode).toBe(400);
    expect((await req("PUT", "/admin/layout/businessProfileTabs", c.admin, { order, reason: "Shop first for the sale" })).statusCode).toBe(200);

    expect((await req("GET", "/layout")).json().businessProfileTabs).toEqual(order);
    const staffView = (await req("GET", "/admin/layout", c.mod)).json().data.find((l: { key: string }) => l.key === "businessProfileTabs");
    expect(staffView.order).toEqual(order);
    expect(staffView.override.reason).toBe("Shop first for the sale");
    const [log] = await ctx.handle.db.select().from(auditLogs).where(eq(auditLogs.action, "site_setting.updated")).orderBy(desc(auditLogs.createdAt)).limit(1);
    expect(log?.targetId).toBe("business_profile_tabs");
  });

  it("rejects orders that drop, repeat or invent tabs", async () => {
    const reason = "Testing validation";
    const put = (order: string[]) => req("PUT", "/admin/layout/businessProfileTabs", c.admin, { order, reason });
    expect((await put(["videos", "about"])).statusCode).toBe(400);
    expect((await put(["videos", "videos", "competitions", "shop", "live", "reviews"])).statusCode).toBe(400);
    expect((await put(["videos", "about", "competitions", "shop", "live", "events"])).statusCode).toBe(400);
  });

  it("orders the main navigation separately, with Compete third by default", async () => {
    expect((await req("GET", "/layout")).json().primaryNav).toEqual(["home", "discover", "competitions", "create", "profile"]);
    const order = ["competitions", "home", "discover", "create", "profile"];
    const put = (list: string, o: string[]) => req("PUT", `/admin/layout/${list}`, c.admin, { order: o, reason: "Competitions first for launch week" });
    expect((await put("primaryNav", ["videos", "home", "discover", "create", "profile"])).statusCode).toBe(400);
    expect((await put("footer", order)).statusCode).toBe(400);
    expect((await put("primaryNav", order)).statusCode).toBe(200);
    const layout = (await req("GET", "/layout")).json();
    expect(layout.primaryNav).toEqual(order);
    expect(layout.businessProfileTabs[0]).toBe("shop"); // the other list is untouched
  });

  it("repairs a stale saved order", () => {
    expect(normalizeTabOrder(["shop", "gone", "shop", "videos"])).toEqual(["shop", "videos", ...BUSINESS_PROFILE_TAB_KEYS.filter((k) => k !== "shop" && k !== "videos")]);
    expect(normalizeTabOrder(null)).toEqual(BUSINESS_PROFILE_TAB_KEYS);
  });
});
