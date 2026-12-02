import { auditLogs, businesses } from "@vybe/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMAILS, login, setup, type TestCtx } from "./helpers";

let ctx: TestCtx;
let layla: string, omar: string, jake: string, sofia: string, maya: string, tom: string;
let saffronId: string, northwindId: string;

beforeAll(async () => {
  ctx = await setup();
  [layla, omar, jake, sofia, maya, tom] = (
    await Promise.all([EMAILS.layla, EMAILS.omar, EMAILS.jake, EMAILS.sofia, EMAILS.maya, EMAILS.tom].map((e) => login(ctx.app, e)))
  ).map((r) => r.cookie) as [string, string, string, string, string, string];
  const all = await ctx.handle.db.select().from(businesses);
  saffronId = all.find((b) => b.slug === "saffron-and-salt")!.id;
  northwindId = all.find((b) => b.slug === "northwind-outdoor")!.id;
});
afterAll(async () => { await ctx.close(); });

const req = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

describe("business onboarding", () => {
  it("needs a business account; personal accounts switch first", async () => {
    const res = await req("POST", "/businesses", sofia, { name: "Not Yet", categorySlug: "food-drink", country: "BR" });
    expect(res.statusCode).toBe(403);
    for (const who of [sofia, maya, tom]) expect((await req("PUT", "/me/account-type", who, { accountType: "business" })).json().user.accountType).toBe("business");
  });

  it("creates a business with the caller as owner and an audit entry", async () => {
    const res = await req("POST", "/businesses", sofia, { name: "Sofia's Street Kitchen", categorySlug: "food-drink", country: "BR", tagline: "Pastel, pão de queijo & more" });
    expect(res.statusCode).toBe(201);
    const { business } = res.json();
    expect(business.slug).toBe("sofia-s-street-kitchen");
    const me = (await req("GET", "/me", sofia)).json().user;
    expect(me.memberships.find((m: { business: { id: string } }) => m.business.id === business.id).role).toBe("owner");
    const logs = await ctx.handle.db.select().from(auditLogs).where(eq(auditLogs.businessId, business.id));
    expect(logs.map((l) => l.action)).toContain("business.created");
  });

  it("de-duplicates generated slugs and rejects taken or reserved custom slugs", async () => {
    const a = await req("POST", "/businesses", maya, { name: "Northwind Outdoor", categorySlug: "home", country: "US" });
    expect(a.json().business.slug).toBe("northwind-outdoor-2");
    const b = await req("POST", "/businesses", maya, { name: "X Studio", slug: "saffron-and-salt", categorySlug: "home", country: "US" });
    expect(b.statusCode).toBe(409);
    const c = await req("POST", "/businesses", maya, { name: "Admin Co", slug: "admin", categorySlug: "home", country: "US" });
    expect(c.statusCode).toBe(409);
  });

  it("puts restricted-category businesses into pending verification", async () => {
    const res = await req("POST", "/businesses", maya, { name: "Maya Wellness", categorySlug: "health", country: "US" });
    expect(res.json().business.verificationStatus).toBe("pending");
  });

  it("requires adulthood and authentication", async () => {
    expect((await req("POST", "/businesses", tom, { name: "Teen Biz", categorySlug: "gaming", country: "US" })).statusCode).toBe(403);
    expect((await req("POST", "/businesses", undefined, { name: "Anon Biz", categorySlug: "gaming", country: "US" })).statusCode).toBe(401);
  });

  it("validates category", async () => {
    const res = await req("POST", "/businesses", maya, { name: "Bad Cat", categorySlug: "nope", country: "US" });
    expect(res.statusCode).toBe(400);
  });
});

describe("public profile", () => {
  it("is readable anonymously without private fields", async () => {
    const res = await req("GET", "/businesses/saffron-and-salt");
    expect(res.statusCode).toBe(200);
    const { business } = res.json();
    expect(business.name).toBe("Saffron & Salt Kitchen");
    expect(business.ownerUserId).toBeUndefined();
    expect(business.contactEmail).toBeUndefined();
  });

  it("hides suspended businesses", async () => {
    await ctx.handle.db.update(businesses).set({ status: "suspended" }).where(eq(businesses.id, northwindId));
    expect((await req("GET", "/businesses/northwind-outdoor")).statusCode).toBe(404);
    await ctx.handle.db.update(businesses).set({ status: "active" }).where(eq(businesses.id, northwindId));
  });
});

describe("tenant isolation (no cross-business access)", () => {
  it("an owner of one business cannot read or edit another business's workspace", async () => {
    expect((await req("GET", `/businesses/${saffronId}/workspace`, jake)).statusCode).toBe(404);
    expect((await req("PATCH", `/businesses/${saffronId}`, jake, { tagline: "hijacked" })).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${saffronId}/members`, jake)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${saffronId}/audit-logs`, jake)).statusCode).toBe(404);
    expect((await req("POST", `/businesses/${saffronId}/members`, jake, { email: EMAILS.sofia, role: "analyst" })).statusCode).toBe(404);
  });

  it("a member id from business A cannot be modified through business B's route", async () => {
    const members = (await req("GET", `/businesses/${saffronId}/members`, layla)).json().data;
    const omarMember = members.find((m: { handle: string }) => m.handle === "omar.creates");
    const res = await req("PATCH", `/businesses/${northwindId}/members/${omarMember.id}`, jake, { role: "analyst" });
    expect(res.statusCode).toBe(404);
  });

  it("consumers have no studio access", async () => {
    expect((await req("GET", `/businesses/${saffronId}/workspace`, maya)).statusCode).toBe(404);
  });
});

describe("roles & permissions", () => {
  it("a content editor can view the workspace but cannot edit the profile or manage the team", async () => {
    const ws = await req("GET", `/businesses/${saffronId}/workspace`, omar);
    expect(ws.statusCode).toBe(200);
    expect(ws.json().membership.role).toBe("content_editor");
    expect((await req("PATCH", `/businesses/${saffronId}`, omar, { tagline: "nope" })).statusCode).toBe(403);
    expect((await req("POST", `/businesses/${saffronId}/members`, omar, { email: EMAILS.sofia, role: "analyst" })).statusCode).toBe(403);
    expect((await req("GET", `/businesses/${saffronId}/audit-logs`, omar)).statusCode).toBe(403);
  });

  it("member emails are only visible to people who can manage the team", async () => {
    const asEditor = (await req("GET", `/businesses/${saffronId}/members`, omar)).json().data;
    expect(asEditor.every((m: { email?: string }) => m.email === undefined)).toBe(true);
    const asOwner = (await req("GET", `/businesses/${saffronId}/members`, layla)).json().data;
    expect(asOwner.every((m: { email?: string }) => typeof m.email === "string")).toBe(true);
  });

  it("owner edits the profile and the change is audited", async () => {
    const res = await req("PATCH", `/businesses/${saffronId}`, layla, { tagline: "Wood-fired Levantine kitchen, Dubai Marina" });
    expect(res.statusCode).toBe(200);
    expect(res.json().business.tagline).toBe("Wood-fired Levantine kitchen, Dubai Marina");
    const logs = (await req("GET", `/businesses/${saffronId}/audit-logs`, layla)).json().data;
    expect(logs[0]).toMatchObject({ action: "business.updated", metadata: { fields: ["tagline"] } });
  });

  it("invitation lifecycle: invite → accept → role change → removal", async () => {
    const inv = await req("POST", `/businesses/${saffronId}/members`, layla, { email: EMAILS.maya, role: "admin" });
    expect(inv.statusCode).toBe(201);
    expect(inv.json().member.status).toBe("invited");

    // Invited (not yet accepted) users have no access.
    expect((await req("GET", `/businesses/${saffronId}/workspace`, maya)).statusCode).toBe(404);
    // Duplicate invite is rejected.
    expect((await req("POST", `/businesses/${saffronId}/members`, layla, { email: EMAILS.maya, role: "admin" })).statusCode).toBe(409);

    const invites = (await req("GET", "/me/invitations", maya)).json().data;
    expect(invites).toHaveLength(1);
    const accept = await req("POST", `/me/invitations/${invites[0].id}/accept`, maya);
    expect(accept.statusCode).toBe(200);
    expect((await req("GET", `/businesses/${saffronId}/workspace`, maya)).json().membership.role).toBe("admin");

    // Admin (maya) cannot create another admin or touch the owner, but can manage the editor.
    expect((await req("POST", `/businesses/${saffronId}/members`, maya, { email: EMAILS.sofia, role: "admin" })).statusCode).toBe(403);
    const members = (await req("GET", `/businesses/${saffronId}/members`, maya)).json().data;
    const owner = members.find((m: { role: string }) => m.role === "owner");
    const editor = members.find((m: { handle: string }) => m.handle === "omar.creates");
    expect((await req("PATCH", `/businesses/${saffronId}/members/${owner.id}`, maya, { role: "analyst" })).statusCode).toBe(403);
    expect((await req("DELETE", `/businesses/${saffronId}/members/${owner.id}`, maya)).statusCode).toBe(403);
    expect((await req("PATCH", `/businesses/${saffronId}/members/${editor.id}`, maya, { role: "manager" })).statusCode).toBe(200);

    // Owner removes the admin; access is gone immediately.
    const mayaMember = members.find((m: { isYou: boolean }) => m.isYou);
    expect((await req("DELETE", `/businesses/${saffronId}/members/${mayaMember.id}`, layla)).statusCode).toBe(204);
    expect((await req("GET", `/businesses/${saffronId}/workspace`, maya)).statusCode).toBe(404);
  });

  it("nobody can grant the owner role or change their own role", async () => {
    expect((await req("POST", `/businesses/${saffronId}/members`, layla, { email: EMAILS.sofia, role: "owner" })).statusCode).toBe(400);
    const members = (await req("GET", `/businesses/${saffronId}/members`, layla)).json().data;
    const self = members.find((m: { isYou: boolean }) => m.isYou);
    expect((await req("PATCH", `/businesses/${saffronId}/members/${self.id}`, layla, { role: "admin" })).statusCode).toBe(403);
  });

  it("permission overrides cannot grant billing to non-owners", async () => {
    const members = (await req("GET", `/businesses/${saffronId}/members`, layla)).json().data;
    const editor = members.find((m: { handle: string }) => m.handle === "omar.creates");
    await req("PATCH", `/businesses/${saffronId}/members/${editor.id}`, layla, { permissionOverrides: { grant: ["business.billing.manage", "audit.view"] } });
    const ws = (await req("GET", `/businesses/${saffronId}/workspace`, omar)).json();
    expect(ws.membership.permissions).toContain("audit.view");
    expect(ws.membership.permissions).not.toContain("business.billing.manage");
  });

  it("suspended businesses become read-only for their own team", async () => {
    await ctx.handle.db.update(businesses).set({ status: "suspended" }).where(eq(businesses.id, northwindId));
    const ws = (await req("GET", `/businesses/${northwindId}/workspace`, jake)).json();
    expect(ws.membership.permissions.sort()).toEqual(["analytics.view", "audit.view"]);
    expect((await req("PATCH", `/businesses/${northwindId}`, jake, { tagline: "x" })).statusCode).toBe(403);
    await ctx.handle.db.update(businesses).set({ status: "active" }).where(eq(businesses.id, northwindId));
  });
});
