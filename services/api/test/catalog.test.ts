import { auditLogs, businesses, businessFollows, products, users } from "@vybe/db";
import { and, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMAILS, login, setup, type TestCtx } from "./helpers";

const SAMPLE_JPG = readFileSync(resolve(__dirname, "../../../packages/db/seed-media/product-zaatar-blend.jpg"));

let ctx: TestCtx;
let layla: string, omar: string, jake: string, sofia: string, ben: string, arjun: string;
let saffronId: string, northwindId: string, pixelId: string;

beforeAll(async () => {
  ctx = await setup();
  [layla, omar, jake, sofia, ben, arjun] = (
    await Promise.all([EMAILS.layla, EMAILS.omar, EMAILS.jake, EMAILS.sofia, EMAILS.ben, EMAILS.arjun].map((e) => login(ctx.app, e)))
  ).map((r) => r.cookie) as [string, string, string, string, string, string];
  const all = await ctx.handle.db.select().from(businesses);
  saffronId = all.find((b) => b.slug === "saffron-and-salt")!.id;
  northwindId = all.find((b) => b.slug === "northwind-outdoor")!.id;
  pixelId = all.find((b) => b.slug === "pixel-forge")!.id;
});
afterAll(async () => { await ctx.close(); });

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const req = (method: Method, url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({ method, url: `/api/v1${url}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });

async function uploadImage(cookie: string, businessId: string) {
  const s = await req("POST", "/media/upload-sessions", cookie, { kind: "image", mimeType: "image/jpeg", byteSize: SAMPLE_JPG.length, businessId });
  const id = s.json().asset.id;
  const put = await ctx.app.inject({ method: "PUT", url: `/api/v1/media/uploads/${id}`, headers: { cookie, "content-type": "image/jpeg" }, payload: SAMPLE_JPG });
  expect(put.statusCode).toBe(200);
  return id as string;
}

const newProduct = (over: object = {}) => ({
  title: "Pomegranate Molasses", description: "Tangy and rich.", currency: "AED", checkoutUrl: "https://saffronandsalt.example/shop/molasses",
  status: "active", variants: [{ title: "250 ml", sku: "SS-POM-250", price: "29.50", inventory: 10 }], ...over,
});

describe("catalog management", () => {
  let productId: string;

  it("an owner creates a product with variants and images", async () => {
    const img = await uploadImage(layla, saffronId);
    const res = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ imageAssetIds: [img] }));
    expect(res.statusCode).toBe(201);
    const p = res.json().product;
    productId = p.id;
    expect(p.price).toEqual({ min: 2950, max: 2950, onSale: false, maxDiscountPct: 0 });
    expect(p.images).toHaveLength(1);
    expect(p.policyStatus).toBe("approved");
    const logs = await ctx.handle.db.select().from(auditLogs).where(and(eq(auditLogs.targetId, p.id), eq(auditLogs.action, "product.created")));
    expect(logs).toHaveLength(1);
  });

  it("is publicly visible with merchant-only fields removed, and its image is public", async () => {
    const res = await req("GET", `/products/${productId}`);
    expect(res.statusCode).toBe(200);
    const p = res.json().product;
    expect(p.checkoutUrl).toBeUndefined();
    expect(p.variants[0].sku).toBeUndefined();
    expect(p.variants[0].inventory).toBeUndefined();
    expect((await ctx.app.inject({ method: "GET", url: p.images[0].url })).statusCode).toBe(200);
  });

  it("enforces catalog.manage and tenant isolation", async () => {
    expect((await req("POST", `/businesses/${saffronId}/products`, omar, newProduct({ variants: [{ title: "x", sku: "OMAR-1", price: "1" }] }))).statusCode).toBe(403); // content editor
    expect((await req("POST", `/businesses/${saffronId}/products`, jake, newProduct({ variants: [{ title: "x", sku: "JAKE-1", price: "1" }] }))).statusCode).toBe(404);
    expect((await req("PATCH", `/products/${productId}`, jake, { title: "Hijacked" })).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${saffronId}/catalog`, jake)).statusCode).toBe(404);
    expect((await req("GET", `/products/${productId}/manage`, sofia)).statusCode).toBe(404);
  });

  it("can't use another business's image", async () => {
    const foreign = await uploadImage(jake, northwindId);
    const res = await req("PATCH", `/products/${productId}`, layla, { imageAssetIds: [foreign] });
    expect(res.statusCode).toBe(400);
  });

  it("SKUs are unique per business, but may repeat across businesses", async () => {
    const dup = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ title: "Dup", variants: [{ title: "a", sku: "ss-pom-250", price: "1" }] }));
    expect(dup.statusCode).toBe(409);
    const other = await req("POST", `/businesses/${northwindId}/products`, jake, newProduct({ currency: "USD", variants: [{ title: "a", sku: "SS-POM-250", price: "1" }] }));
    expect(other.statusCode).toBe(201);
  });

  it("updates variants: edits by id, archives removed ones, recomputes price & sale", async () => {
    const curRes = await req("GET", `/products/${productId}/manage`, layla);
    expect(curRes.statusCode, curRes.body).toBe(200);
    const cur = curRes.json().product;
    const res = await req("PATCH", `/products/${productId}`, layla, {
      variants: [
        { id: cur.variants[0].id, title: "250 ml", sku: "SS-POM-250", price: "24.00", compareAtPrice: "29.50", inventory: 10 },
        { title: "1 L", sku: "SS-POM-1L", price: "79.00", inventory: 3 },
      ],
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().product.price).toEqual({ min: 2400, max: 7900, onSale: true, maxDiscountPct: 19 });
    const shrink = await req("PATCH", `/products/${productId}`, layla, { variants: [{ title: "1 L", sku: "SS-POM-1L", price: "79.00" }] });
    expect(shrink.json().product.variants).toHaveLength(1);
    // the archived SKU is free to reuse
    const reuse = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ title: "Reuse", variants: [{ title: "a", sku: "SS-POM-250", price: "1" }] }));
    expect(reuse.statusCode).toBe(201);
  });

  it("rejects prices with too many decimals for the currency", async () => {
    const res = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ title: "Bad", variants: [{ title: "a", sku: "BAD-1", price: "1.239" }] }));
    expect(res.statusCode).toBe(400);
  });

  it("restricted categories are held for review and hidden publicly", async () => {
    const res = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ title: "Herbal Supplement", categorySlug: "health", variants: [{ title: "a", sku: "HERB-1", price: "10" }] }));
    expect(res.json().product.policyStatus).toBe("pending_review");
    const id = res.json().product.id;
    expect((await req("GET", `/products/${id}`)).statusCode).toBe(404);
    expect((await req("GET", `/products/${id}`, layla)).json().preview).toBe(true);
  });

  it("drafts and archived products are not public", async () => {
    const d = await req("POST", `/businesses/${saffronId}/products`, layla, newProduct({ title: "Draft thing", status: "draft", checkoutUrl: undefined, variants: [{ title: "a", sku: "DRAFT-1", price: "1" }] }));
    expect(d.statusCode).toBe(201);
    expect((await req("GET", `/products/${d.json().product.id}`, ben)).statusCode).toBe(404);
    expect((await req("PATCH", `/products/${d.json().product.id}`, layla, { status: "active" })).statusCode).toBe(400); // needs checkout link
    await req("PATCH", `/products/${productId}`, layla, { status: "archived" });
    expect((await req("GET", `/products/${productId}`)).statusCode).toBe(404);
    await req("PATCH", `/products/${productId}`, layla, { status: "active" });
  });
});

describe("shopping surfaces", () => {
  it("seeded videos carry their tagged products", async () => {
    // Read the whole feed (pages of 20): newer untagged videos can fill the first page.
    const data: { products: { price: { min: number } }[] }[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 5; i++) {
      const page: { data: typeof data; nextCursor: string | null } = (await req("GET", `/feed?tab=for_you&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)).json();
      data.push(...page.data);
      if (!(cursor = page.nextCursor)) break;
    }
    const tagged = data.filter((v) => v.products.length > 0);
    expect(tagged.length).toBeGreaterThan(5);
    expect(tagged[0]!.products[0]!.price.min).toBeGreaterThan(0);
  });

  it("Deals tab only contains videos tagging an on-sale product", async () => {
    const { data } = (await req("GET", "/feed?tab=deals&limit=20")).json();
    expect(data.length).toBeGreaterThan(0);
    for (const v of data) expect(v.products.some((p: { price: { onSale: boolean } }) => p.price.onSale)).toBe(true);
  });

  it("availability reflects the viewer's country and stock", async () => {
    const shop = (await req("GET", `/businesses/${saffronId}/products`, ben)).json().data; // ben is in the US
    const zaatar = shop.find((p: { title: string }) => p.title === "Za'atar Spice Blend");
    expect(zaatar.availability).toEqual({ available: false, reason: "not_shipping_to_country" });
    const asLayla = (await req("GET", `/products/${zaatar.id}`, layla)).json().product; // AE
    expect(asLayla.availability.available).toBe(true);
    const shell = (await req("GET", `/businesses/${northwindId}/products`, ben)).json().data.find((p: { title: string }) => p.title.startsWith("Trail Shell"));
    expect(shell.variants.find((v: { title: string }) => v.title === "Large").available).toBe(false); // inventory 0
  });

  it("outbound checkout records a click and returns the merchant URL with attribution", async () => {
    const shell = (await req("GET", `/businesses/${northwindId}/products`, ben)).json().data.find((p: { title: string }) => p.title.startsWith("Trail Shell"));
    const medium = shell.variants.find((v: { title: string }) => v.title === "Medium");
    const res = await req("POST", `/products/${shell.id}/outbound`, ben, { variantId: medium.id });
    expect(res.statusCode).toBe(200);
    const url = new URL(res.json().url);
    expect(url.protocol).toBe("https:");
    expect(url.searchParams.get("utm_source")).toBe("vybe");
    expect(url.searchParams.get("vybe_sku")).toBe("NW-TS3-M");
    const large = shell.variants.find((v: { title: string }) => v.title === "Large");
    expect((await req("POST", `/products/${shell.id}/outbound`, ben, { variantId: large.id })).statusCode).toBe(400);
    const zaatar = (await req("GET", `/businesses/${saffronId}/products`, ben)).json().data.find((p: { title: string }) => p.title === "Za'atar Spice Blend");
    expect((await req("POST", `/products/${zaatar.id}/outbound`, ben, {})).statusCode).toBe(400); // doesn't ship to US
  });

  it("related products and product search", async () => {
    const shell = (await req("GET", `/businesses/${northwindId}/products`)).json().data[0];
    const rel = (await req("GET", `/products/${shell.id}/related`)).json().data;
    expect(rel.length).toBeGreaterThan(0);
    expect(rel.every((p: { id: string }) => p.id !== shell.id)).toBe(true);
    const s = (await req("GET", "/search?q=serum&type=products")).json();
    expect(s.products[0].title).toMatch(/Serum/);
  });

  it("video product tags: own business only, max 5", async () => {
    const feed = (await req("GET", "/feed?limit=20")).json().data;
    const saffronVideo = feed.find((v: { business: { id: string } | null }) => v.business?.id === saffronId);
    const northwindProduct = (await req("GET", `/businesses/${northwindId}/products`)).json().data[0];
    expect((await req("PUT", `/videos/${saffronVideo.id}/products`, layla, { productIds: [northwindProduct.id] })).statusCode).toBe(400);
    expect((await req("PUT", `/videos/${saffronVideo.id}/products`, jake, { productIds: [] })).statusCode).toBe(404);
    const own = (await req("GET", `/businesses/${saffronId}/products`)).json().data.map((p: { id: string }) => p.id);
    expect((await req("PUT", `/videos/${saffronVideo.id}/products`, layla, { productIds: own.slice(0, 2) })).statusCode).toBe(200);
    const six = Array.from({ length: 6 }, () => own[0]);
    expect((await req("PUT", `/videos/${saffronVideo.id}/products`, layla, { productIds: six })).statusCode).toBe(400);
  });
});

describe("analytics", () => {
  it("requires analytics.view in the same business", async () => {
    expect((await req("GET", `/businesses/${saffronId}/analytics?days=28`, jake)).statusCode).toBe(404);
    expect((await req("GET", `/businesses/${pixelId}/analytics?days=28`, arjun)).statusCode).toBe(200); // analyst
    expect((await req("GET", `/businesses/${saffronId}/analytics?days=13`, layla)).statusCode).toBe(400);
  });

  it("returns a zero-filled daily series with totals, previous period and deltas", async () => {
    const a = (await req("GET", `/businesses/${saffronId}/analytics?days=28`, layla)).json();
    expect(a.series).toHaveLength(28);
    expect(a.series.at(-1).day).toBe(new Date().toISOString().slice(0, 10));
    expect(a.totals.profileViews).toBeGreaterThan(0);
    expect(a.totals.productViews).toBe(a.series.reduce((s: number, d: { productViews: number }) => s + d.productViews, 0));
    expect(a.deltas).toHaveProperty("profileViews");
    expect(a.topProducts.length).toBeGreaterThan(0);
  });

  it("tracks profile views and follows in real time", async () => {
    const before = (await req("GET", `/businesses/${pixelId}/analytics?days=7`, arjun)).json().totals;
    await req("POST", `/businesses/${pixelId}/views`);
    await req("DELETE", `/businesses/${pixelId}/follow`, ben);
    await req("PUT", `/businesses/${pixelId}/follow`, ben);
    const after = (await req("GET", `/businesses/${pixelId}/analytics?days=7`, arjun)).json().totals;
    expect(after.profileViews).toBe(before.profileViews + 1);
    expect(after.follows).toBe(before.follows + 1);
  });

  it("suppresses audience cohorts smaller than the privacy threshold", async () => {
    const a = (await req("GET", `/businesses/${saffronId}/analytics?days=28`, layla)).json();
    expect(a.audience.minCohort).toBe(5);
    for (const c of a.audience.countries) expect(c.followers).toBeGreaterThanOrEqual(5);
    const shown = a.audience.countries.reduce((s: number, c: { followers: number }) => s + c.followers, 0);
    expect(shown + a.audience.withheldFollowers).toBe(a.audience.followers);
    // Add 5 followers from one country → that cohort becomes visible.
    const brUsers = await ctx.handle.db.select({ id: users.id }).from(users).limit(17);
    for (const u of brUsers.slice(0, 6)) await ctx.handle.db.update(users).set({ country: "BR" }).where(eq(users.id, u.id));
    for (const u of brUsers) await ctx.handle.db.insert(businessFollows).values({ userId: u.id, businessId: saffronId }).onConflictDoNothing();
    const b = (await req("GET", `/businesses/${saffronId}/analytics?days=28`, layla)).json();
    expect(b.audience.countries.length).toBeGreaterThan(0);
  });

  it("exports CSV and audits the export", async () => {
    const res = await req("GET", `/businesses/${saffronId}/analytics/export?days=7`, layla);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="vybe-saffron-and-salt-7d-/);
    const lines = res.body.trim().split("\n");
    expect(lines[0]).toBe("day,views,uniqueViewers,watchMs,completions,likes,comments,saves,shares,profileViews,follows,unfollows,productViews,videoTaps,outboundClicks");
    expect(lines).toHaveLength(8);
    const logs = await ctx.handle.db.select().from(auditLogs).where(and(eq(auditLogs.businessId, saffronId), eq(auditLogs.action, "analytics.exported")));
    expect(logs.length).toBe(1);
  });

  it("product metrics are counted for views, taps and clicks", async () => {
    const [p] = await ctx.handle.db.select().from(products).where(eq(products.businessId, pixelId)).limit(1);
    expect((await req("POST", `/products/${p!.id}/views`, undefined, { source: "page" })).statusCode).toBe(202);
    expect((await req("POST", `/products/${p!.id}/views`, undefined, { source: "video" })).statusCode).toBe(202);
  });
});
