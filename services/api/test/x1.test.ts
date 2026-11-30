/**
 * Expansion X1 — feature flags, regional preferences, content translation, services in the catalog,
 * the Support & Dispute Center, business verification levels and the ledger.
 */
import { auditLogs, businessVerifications, businesses, ledgerEntries, notifications, products, users } from "@vybe/db";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { balances, debitIfCovered, post } from "../src/lib/ledger";
import { MemoryEmailProvider } from "../src/email/provider";
import { tickVerification } from "../src/modules/verification";
import { login, setup, type TestCtx } from "./helpers";

const SAMPLE_JPG = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/product-zaatar-blend.jpg"));

let ctx: TestCtx;
const c = {} as Record<"layla" | "jake" | "priya" | "hamza" | "lena" | "ben" | "maya" | "sofia" | "mod" | "admin", string>;
const ids = {} as Record<keyof typeof c, string>;
let saffron: string, northwind: string, lumen: string, karachi: string, pixel: string;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const db = () => ctx.handle.db;

async function uploadImage(cookie: string, businessId?: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "image", mimeType: "image/jpeg", byteSize: SAMPLE_JPG.length, ...(businessId && { businessId }) });
  const id = s.json().asset.id as string;
  const put = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": "image/jpeg" }, payload: SAMPLE_JPG });
  expect(put.statusCode).toBe(200);
  return id;
}

beforeAll(async () => {
  ctx = await setup();
  const emails = {
    layla: "layla@saffronandsalt.example", jake: "jake@northwindoutdoor.example", priya: "priya@lumenskin.example", hamza: "hamza@karachithreads.example",
    lena: "lena@pixelforge.example", ben: "ben@example.com", maya: "maya@example.com", sofia: "sofia@example.com", mod: "trust@vybe.example", admin: "ops@vybe.example",
  };
  for (const [k, email] of Object.entries(emails)) {
    const r = await login(ctx.app, email);
    c[k as keyof typeof c] = r.cookie;
    ids[k as keyof typeof c] = r.me.id;
  }
  const bs = await db().select().from(businesses);
  const s = (slug: string) => bs.find((b) => b.slug === slug)!.id;
  saffron = s("saffron-and-salt"); northwind = s("northwind-outdoor"); lumen = s("lumen-skin-lab"); karachi = s("karachi-threads"); pixel = s("pixel-forge");
});
afterAll(async () => { await ctx?.close(); });

describe("feature flags", () => {
  it("are evaluated for every viewer, signed in or not", async () => {
    const r = await req("GET", "/flags");
    expect(r.statusCode).toBe(200);
    expect(r.json().flags.support_center).toBe(true);
  });

  it("only admins change them; a disabled feature behaves as if it doesn't exist", async () => {
    const body = { state: "off", reason: "Testing the kill switch" };
    expect((await req("PUT", "/admin/flags/support_center", c.mod, body)).statusCode).toBe(403);
    expect((await req("PUT", "/admin/flags/support_center", c.ben, body)).statusCode).toBe(404);
    expect((await req("PUT", "/admin/flags/support_center", c.admin, body)).statusCode).toBe(200);
    expect((await req("GET", "/support/cases", c.ben)).statusCode).toBe(404);

    // Staff-only: staff see it, everyone else doesn't.
    await req("PUT", "/admin/flags/support_center", c.admin, { state: "staff", reason: "Internal testing first" });
    expect((await req("GET", "/support/cases", c.ben)).statusCode).toBe(404);
    expect((await req("GET", "/flags", c.mod)).json().flags.support_center).toBe(true);

    await req("PUT", "/admin/flags/support_center", c.admin, { state: "on", reason: "Back on for everyone" });
    expect((await req("GET", "/support/cases", c.ben)).statusCode).toBe(200);
    const [log] = await db().select().from(auditLogs).where(eq(auditLogs.action, "feature_flag.updated")).orderBy(desc(auditLogs.createdAt)).limit(1);
    expect(log?.targetId).toBe("support_center");
  });

  it("requires a reason", async () => {
    expect((await req("PUT", "/admin/flags/support_center", c.admin, { state: "on", reason: "" })).statusCode).toBe(400);
  });
});

describe("language and time zone", () => {
  it("saves a supported language and a real time zone", async () => {
    const r = await req("PATCH", "/me/regional", c.maya, { locale: "ar", timeZone: "Asia/Dubai" });
    expect(r.statusCode).toBe(200);
    expect(r.json().user).toMatchObject({ locale: "ar", timeZone: "Asia/Dubai" });
    expect((await req("PATCH", "/me/regional", c.maya, { locale: "fr" })).statusCode).toBe(400);
    expect((await req("PATCH", "/me/regional", c.maya, { timeZone: "Mars/Olympus" })).statusCode).toBe(400);
    expect((await req("PATCH", "/me/regional", undefined, { locale: "en" })).statusCode).toBe(401);
  });

  it("lists locales with their direction", async () => {
    const r = (await req("GET", "/locales")).json();
    expect(r.data.find((l: { code: string }) => l.code === "ar")).toMatchObject({ dir: "rtl", draft: true });
  });
});

describe("content translation", () => {
  it("translates visible content, labels machine output and caches it", async () => {
    const feed = (await req("GET", "/feed?tab=trending&limit=1")).json().data[0];
    const a = await req("POST", "/translations", c.ben, { sourceType: "video_caption", sourceId: feed.id, target: "ar" });
    expect(a.statusCode).toBe(200);
    const t = a.json().translation;
    expect(t).toMatchObject({ machine: true, provider: "mock", original: feed.caption });
    expect(t.label).toMatch(/mock/i);
    const b = (await req("POST", "/translations", undefined, { sourceType: "video_caption", sourceId: feed.id, target: "ar" })).json().translation;
    expect(b.id).toBe(t.id);

    expect((await req("POST", `/translations/${t.id}/report`, c.ben, { reason: "inaccurate", suggestion: "Better wording" })).statusCode).toBe(201);
    expect((await req("POST", `/translations/${t.id}/report`, c.ben, { reason: "inaccurate" })).statusCode).toBe(409);
  });

  it("won't translate content the viewer can't see", async () => {
    const [draft] = await db().insert(products).values({ businessId: saffron, title: "Secret", description: "Unreleased recipe", currency: "AED", status: "draft" }).returning();
    expect((await req("POST", "/translations", c.ben, { sourceType: "product_description", sourceId: draft!.id, target: "ur" })).statusCode).toBe(404);
  });

  it("the mock provider can't run in production", () => {
    expect(() => loadConfig({
      NODE_ENV: "production", TRANSLATION_PROVIDER: "mock", DATABASE_URL: "postgres://x/y", SESSION_SECRET: "x".repeat(40),
      CARRIER_WEBHOOK_SECRET: "y".repeat(40), FULFILLMENT_DATA_KEY: "a".repeat(64),
    })).toThrow(/mock translation/);
  });
});

describe("services in the catalog", () => {
  const service = { title: "Spice market tour", currency: "AED", kind: "service", durationMinutes: 90, serviceLocation: "at_customer", status: "active", variants: [{ title: "Per group", sku: "SS-TOUR-1", price: "300" }] };

  it("businesses list services with a duration and location, without a checkout link", async () => {
    const r = await req("POST", `/businesses/${saffron}/products`, c.layla, service);
    expect(r.statusCode).toBe(201);
    const p = r.json().product;
    expect(p).toMatchObject({ kind: "service", durationMinutes: 90, serviceLocation: "at_customer", shipsTo: null });
    expect(p.availability.available).toBe(true);
    const pub = (await req("GET", `/products/${p.id}`)).json().product;
    expect(pub).toMatchObject({ kind: "service", durationMinutes: 90 });
  });

  it("validates kind-specific fields on create and update", async () => {
    expect((await req("POST", `/businesses/${saffron}/products`, c.layla, { ...service, durationMinutes: undefined, variants: [{ title: "x", sku: "SS-T-2", price: "1" }] })).statusCode).toBe(400);
    const prod = (await req("POST", `/businesses/${saffron}/products`, c.layla, { title: "Olive oil", currency: "AED", variants: [{ title: "1 L", sku: "SS-OIL-1", price: "40" }] })).json().product;
    // Turning a product into a service needs the service fields.
    expect((await req("PATCH", `/products/${prod.id}`, c.layla, { kind: "service" })).statusCode).toBe(400);
    expect((await req("PATCH", `/products/${prod.id}`, c.layla, { fulfillmentOptions: ["pickup"] })).statusCode).toBe(400);
    const ok = await req("PATCH", `/products/${prod.id}`, c.layla, { fulfillmentOptions: ["pickup"], pickupNote: "Jumeirah, 10:00–22:00", tags: ["olive oil", "Olive Oil"] });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().product.tags).toEqual(["olive oil"]);
  });

  it("the seeded service is public", async () => {
    const [svc] = await db().select().from(products).where(eq(products.kind, "service"));
    expect((await req("GET", `/products/${svc!.id}`)).json().product.kind).toBe("service");
  });
});

describe("Support & Dispute Center", () => {
  let caseId: string;
  let shell: string;

  it("customers open a case about a product; it goes to that business with a response window", async () => {
    [{ id: shell }] = await db().select({ id: products.id }).from(products).where(eq(products.title, "Trail Shell 3L Jacket")) as [{ id: string }];
    const evidence = await uploadImage(c.ben);
    const r = await req("POST", "/support/cases", c.ben, {
      category: "order", subject: "Zip broke after one hike", description: "The main zip separated on my second hike. Photos attached.", link: { type: "product", id: shell }, evidenceAssetIds: [evidence],
    });
    expect(r.statusCode).toBe(201);
    const k = r.json().case;
    caseId = k.id;
    expect(k.reference).toMatch(/^VB-[2-9A-HJKMNP-Z]{6}$/);
    expect(k).toMatchObject({ status: "awaiting_business", responsibility: "business", business: { id: northwind }, viewerSide: "customer" });
    expect(k.actions).toEqual(expect.arrayContaining(["reply", "close"]));
    expect(k.actions).not.toContain("escalate"); // not before the business's window
    expect(new Date(k.respondBy).getTime()).toBeGreaterThan(Date.now() + 71 * 3_600_000);

    const [n] = await db().select().from(notifications).where(and(eq(notifications.userId, ids.jake), eq(notifications.type, "business.support_case"))).orderBy(desc(notifications.createdAt)).limit(1);
    expect(n?.title).toContain(k.reference);
    // The business sees the evidence; another business doesn't.
    const ev = k.events.find((e: { kind: string }) => e.kind === "evidence").evidenceUrl as string;
    expect((await ctx.app.inject({ method: "GET", url: ev, headers: { cookie: c.jake } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url: ev, headers: { cookie: c.layla } })).statusCode).not.toBe(200);
  });

  it("validates the link and evidence", async () => {
    expect((await req("POST", "/support/cases", c.ben, { category: "order", subject: "No link here", description: "This order case has nothing linked to it at all." })).statusCode).toBe(400);
    expect((await req("POST", "/support/cases", c.ben, { category: "order", subject: "Wrong link type", description: "Linking an order case to a competition is not allowed.", link: { type: "competition", id: shell } })).statusCode).toBe(400);
    const notMine = await uploadImage(c.maya);
    expect((await req("POST", "/support/cases", c.ben, { category: "account", subject: "Someone else's photo", description: "Trying to attach an image I didn't upload.", evidenceAssetIds: [notMine] })).statusCode).toBe(400);
  });

  it("only the parties and staff can see a case", async () => {
    expect((await req("GET", `/support/cases/${caseId}`, c.layla)).statusCode).toBe(404);
    expect((await req("GET", `/support/cases/${caseId}`, c.maya)).statusCode).toBe(404);
    expect((await req("GET", `/support/cases/${caseId}`, c.jake)).json().case.viewerSide).toBe("business");
    const list = (await req("GET", `/businesses/${northwind}/support-cases`, c.jake)).json().data;
    expect(list.some((x: { id: string }) => x.id === caseId)).toBe(true);
    expect((await req("GET", `/businesses/${northwind}/support-cases`, c.layla)).statusCode).toBe(404);
  });

  it("follows the state machine: reply, escalate, internal notes, resolve, reopen, close", async () => {
    expect((await req("POST", `/support/cases/${caseId}/resolve`, c.ben, { resolution: "I'd like to resolve it myself" })).statusCode).toBe(409);
    expect((await req("POST", `/support/cases/${caseId}/escalate`, c.ben, {})).statusCode).toBe(409);

    const reply = await req("POST", `/support/cases/${caseId}/reply`, c.jake, { body: "Sorry about that — can you send your order number?" });
    expect(reply.json().case.status).toBe("awaiting_customer");
    const esc = await req("POST", `/support/cases/${caseId}/escalate`, c.ben, { note: "They want me to pay return shipping for a defect." });
    expect(esc.json().case.status).toBe("escalated");
    expect((await req("POST", `/support/cases/${caseId}/escalate`, c.jake, {})).statusCode).toBe(409);

    expect((await req("POST", `/admin/support/${caseId}/note`, c.mod, { body: "Defect visible in photo 1." })).statusCode).toBe(201);
    const customerView = (await req("GET", `/support/cases/${caseId}`, c.ben)).json().case;
    expect(customerView.events.some((e: { kind: string }) => e.kind === "internal_note")).toBe(false);
    const staffView = (await req("GET", `/support/cases/${caseId}`, c.mod)).json().case;
    expect(staffView.events.some((e: { kind: string }) => e.kind === "internal_note")).toBe(true);
    expect((await req("GET", "/admin/support?view=escalated", c.mod)).json().data.some((x: { id: string }) => x.id === caseId)).toBe(true);

    const resolved = await req("POST", `/support/cases/${caseId}/resolve`, c.mod, { resolution: "Northwind will send a prepaid return label and a replacement." });
    expect(resolved.json().case).toMatchObject({ status: "resolved", resolution: expect.stringContaining("prepaid") });
    const [audit] = await db().select().from(auditLogs).where(eq(auditLogs.action, "support.resolve")).limit(1);
    expect(audit?.targetId).toBe(caseId);

    const reopened = await req("POST", `/support/cases/${caseId}/reopen`, c.ben, { body: "The label never arrived." });
    expect(reopened.json().case.status).toBe("escalated");
    expect((await req("POST", `/support/cases/${caseId}/close`, c.ben, { note: "Label arrived, thanks." })).json().case.status).toBe("closed");
    expect((await req("POST", `/support/cases/${caseId}/reply`, c.ben, { body: "One more thing" })).statusCode).toBe(409);
  });

  it("platform cases go straight to VYBE support", async () => {
    const r = await req("POST", "/support/cases", c.maya, { category: "account", subject: "Locked out after password reset", description: "I reset my password and now I can't sign in on my phone." });
    expect(r.json().case).toMatchObject({ status: "open", responsibility: "platform", business: null });
    const q = (await req("GET", "/admin/support?view=queue", c.mod)).json();
    expect(q.data.some((x: { id: string }) => x.id === r.json().case.id)).toBe(true);
    expect((await req("GET", "/admin/support", c.ben)).statusCode).toBe(404);
    const reply = await req("POST", `/support/cases/${r.json().case.id}/reply`, c.mod, { body: "We've sent a sign-in link to your email." });
    expect(reply.json().case.status).toBe("awaiting_customer");
  });

  it("customers see their own cases only", async () => {
    const mine = (await req("GET", "/support/cases", c.ben)).json().data;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((x: { reference: string }) => x.reference !== "VB-ACC0K7")).toBe(true);
  });
});

describe("business verification levels", () => {
  it("shows each level with what it does and doesn't verify", async () => {
    const r = (await req("GET", `/businesses/${saffron}/verification`, c.layla)).json();
    expect(r.levels.map((l: { status: string }) => l.status)).toEqual(["verified", "verified", "verified", "verified"]);
    expect(r.levels[0].doesNotVerify).toBeTruthy();
    expect(r.reviewNote).toMatch(/manual document reviews/);
    const pub = (await req("GET", "/businesses/pixel-forge")).json().business;
    expect(pub.verifications.map((v: { level: string }) => v.level)).toEqual(["registration"]);
  });

  it("checks near expiry can be renewed", async () => {
    const reg = (await req("GET", `/businesses/${northwind}/verification`, c.jake)).json().levels.find((l: { level: string }) => l.level === "registration");
    expect(reg).toMatchObject({ status: "verified", canRequest: true });
  });

  it("contact checks use an emailed code with limited attempts", async () => {
    const email = ctx.services.email as MemoryEmailProvider;
    const r = await req("POST", `/businesses/${lumen}/verification`, c.priya, { level: "contact" });
    expect(r.statusCode).toBe(201);
    const msg = email.sent.find((m) => m.to === "care@lumenskin.example")!;
    const code = /(\d{6})/.exec(msg.text)![1]!;
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await req("POST", `/businesses/${lumen}/verification/contact/confirm`, c.priya, { code: wrong })).statusCode).toBe(400);
    const ok = await req("POST", `/businesses/${lumen}/verification/contact/confirm`, c.priya, { code });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().levels[0]).toMatchObject({ level: "contact", status: "verified" });
    expect((await req("POST", `/businesses/${lumen}/verification`, c.priya, { level: "contact" })).statusCode).toBe(409);
  });

  it("enforces prerequisites, document ownership and contact details", async () => {
    expect((await req("POST", `/businesses/${karachi}/verification`, c.hamza, { level: "contact" })).statusCode).toBe(400); // no contact email
    const doc = await uploadImage(c.hamza, karachi);
    expect((await req("POST", `/businesses/${karachi}/verification`, c.hamza, { level: "identity", fullName: "Hamza Qureshi", documentType: "passport", documentAssetIds: [doc] })).statusCode).toBe(409);
    expect((await req("POST", `/businesses/${karachi}/verification`, c.hamza, { level: "campaign", contactPhone: "+92 300 1234567", purpose: "Run a giveaway for our new collection." })).statusCode).toBe(409);
    const notMine = await uploadImage(c.ben);
    expect((await req("POST", `/businesses/${karachi}/verification`, c.hamza, { level: "registration", legalName: "Karachi Threads (Pvt) Ltd", registrationNumber: "PK-0099", registrationCountry: "PK", documentAssetIds: [notMine] })).statusCode).toBe(400);
    const r = await req("POST", `/businesses/${karachi}/verification`, c.hamza, { level: "registration", legalName: "Karachi Threads (Pvt) Ltd", registrationNumber: "PK-0099", registrationCountry: "PK", documentAssetIds: [doc] });
    expect(r.statusCode).toBe(201);
    expect((await db().select().from(businesses).where(eq(businesses.id, karachi)))[0]!.verificationStatus).toBe("pending");
    // Staff can open the document; another business can't.
    const queue = (await req("GET", "/admin/verification-requests", c.mod)).json().data;
    const item = queue.find((x: { business: { id: string } }) => x.business.id === karachi);
    expect((await ctx.app.inject({ method: "GET", url: item.documents[0].url, headers: { cookie: c.mod } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: "GET", url: item.documents[0].url, headers: { cookie: c.layla } })).statusCode).not.toBe(200);
  });

  it("staff review requests; approval updates the public badge and notifies the owner", async () => {
    const queue = (await req("GET", "/admin/verification-requests", c.mod)).json().data;
    const lumenReq = queue.find((x: { business: { id: string } }) => x.business.id === lumen);
    expect(lumenReq.level).toBe("registration");
    expect((await req("POST", `/admin/verification-requests/${lumenReq.id}/review`, c.ben, { decision: "verified", note: "Looks good" })).statusCode).toBe(404);
    const r = await req("POST", `/admin/verification-requests/${lumenReq.id}/review`, c.mod, { decision: "verified", note: "Companies House record matches the documents." });
    expect(r.statusCode).toBe(200);
    expect((await db().select().from(businesses).where(eq(businesses.id, lumen)))[0]!.verificationStatus).toBe("verified");
    expect((await req("POST", `/admin/verification-requests/${lumenReq.id}/review`, c.mod, { decision: "rejected", note: "Twice" })).statusCode).toBe(409);
    const [n] = await db().select().from(notifications).where(and(eq(notifications.userId, ids.priya), eq(notifications.type, "business.verification"))).orderBy(desc(notifications.createdAt)).limit(1);
    expect(n?.title).toMatch(/Registered business/);
  });

  it("revoked and expired checks remove the badge, and ad access with it", async () => {
    const [pix] = await db().select().from(businessVerifications).where(and(eq(businessVerifications.businessId, pixel), eq(businessVerifications.level, "registration")));
    expect((await req("POST", `/admin/verification-requests/${pix!.id}/revoke`, c.mod, { note: "Registration lapsed per registry." })).statusCode).toBe(200);
    expect((await db().select().from(businesses).where(eq(businesses.id, pixel)))[0]!.verificationStatus).toBe("unverified");

    await db().update(businessVerifications).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(businessVerifications.businessId, northwind), eq(businessVerifications.level, "registration")));
    const t = await tickVerification(db());
    expect(t.expired).toBeGreaterThanOrEqual(1);
    expect((await db().select().from(businesses).where(eq(businesses.id, northwind)))[0]!.verificationStatus).toBe("unverified");
    const levels = (await req("GET", `/businesses/${northwind}/verification`, c.jake)).json().levels;
    expect(levels.find((l: { level: string }) => l.level === "registration").status).toBe("expired");
  });
});

describe("ledger", () => {
  it("posts once per idempotency key and derives balances from entries", async () => {
    const base = { ledger: "loyalty_points" as const, accountType: "user" as const, accountId: ids.ben, scopeId: saffron, unit: "PTS", kind: "earn" };
    const a = await post(db(), { ...base, amount: 50, idempotencyKey: "visit-1" });
    const b = await post(db(), { ...base, amount: 50, idempotencyKey: "visit-1" });
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    expect(b.entry.id).toBe(a.entry.id);
    await post(db(), { ...base, amount: 30, idempotencyKey: "visit-2" });
    expect((await balances(db(), "loyalty_points", "user", ids.ben, saffron)).PTS?.available).toBe(80);
  });

  it("debits only when covered, and retries don't debit twice", async () => {
    const base = { ledger: "loyalty_points" as const, accountType: "user" as const, accountId: ids.ben, scopeId: saffron, unit: "PTS", kind: "redeem" };
    expect((await db().transaction((tx) => debitIfCovered(tx, { ...base, amount: -500, idempotencyKey: "redeem-big" }))).ok).toBe(false);
    expect((await db().transaction((tx) => debitIfCovered(tx, { ...base, amount: -60, idempotencyKey: "redeem-1" }))).ok).toBe(true);
    const retry = await db().transaction((tx) => debitIfCovered(tx, { ...base, amount: -60, idempotencyKey: "redeem-1" }));
    expect(retry).toMatchObject({ ok: true, duplicate: true });
    expect((await balances(db(), "loyalty_points", "user", ids.ben, saffron)).PTS?.available).toBe(20);
    expect((await db().select().from(ledgerEntries).where(eq(ledgerEntries.accountId, ids.ben))).length).toBe(3);
  });
});

void users;
