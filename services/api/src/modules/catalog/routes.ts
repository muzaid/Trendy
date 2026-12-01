import { affiliateLinks, affiliateOffers, businesses, categories, productVariants, products, videoProducts, videos, adClicks } from "@vybe/db";
import { catalogKindIssues, createProductSchema, tagProductsSchema, updateProductSchema, AD_CLICK_ID } from "@vybe/domain";
import { and, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../../lib/errors";
import { bumpProduct, markUnique, viewerKey } from "../../lib/metrics";
import { requireBusinessAccess, requireUser, type AnyRequest } from "../../lib/session";
import { requireFlag } from "../../lib/flags";
import type { ModulePlugin } from "../types";
import { hydrate, publicEligibility, videoSelect } from "../videos/query";
import { isPublic, loadProducts, publicProduct, setVideoTags, syncImages, syncVariants } from "./service";

const idParam = z.object({ id: z.string().uuid() });
const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(["all", "draft", "active", "archived", "review"]).default("all"),
});

/** Translate unique-violation on SKU into a friendly 409. */
function skuConflict(e: unknown): never {
  const msg = String((e as { message?: string; cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? "");
  if (msg.includes("product_variants_sku_uq") || (e as { code?: string })?.code === "23505") {
    throw conflict("A SKU in this product is already used by another product in your catalog.", [{ path: "variants", message: "Duplicate SKU" }]);
  }
  throw e;
}

export const catalogRoutes: ModulePlugin = async (app, { db, config }) => {
  async function resolveCategory(slug?: string) {
    if (!slug) return null;
    const [c] = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
    if (!c) throw invalid("Unknown category", [{ path: "categorySlug", message: "Unknown category" }]);
    return c;
  }

  async function loadOwned(req: AnyRequest, id: string, permission: "catalog.manage" | null) {
    const [p] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!p) throw notFound("Product");
    const access = await requireBusinessAccess(db, req, p.businessId, permission ?? undefined);
    return { p, access };
  }

  // ── Studio: create ──
  app.post("/businesses/:id/products", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["catalog"], params: idParam, body: createProductSchema } }, async (req, reply) => {
    const access = await requireBusinessAccess(db, req, req.params.id, "catalog.manage");
    const input = req.body;
    if (input.kind === "service") await requireFlag(db, "service_catalog", req.user);
    const category = await resolveCategory(input.categorySlug);
    // Restricted categories (e.g. health, finance) are held for policy review before going public.
    const policyStatus = category?.restricted ? "pending_review" : "approved";
    const id = await db.transaction(async (tx) => {
      const [p] = await tx.insert(products).values({
        businessId: access.businessId, title: input.title, description: input.description, categoryId: category?.id ?? access.business.categoryId,
        currency: input.currency, status: input.status, policyStatus, policyReason: category?.restricted ? `${category.name} products require review` : null,
        checkoutUrl: input.checkoutUrl ?? null, shipsTo: input.kind === "service" ? null : input.shipsTo ?? null,
        deliveryEstimate: input.deliveryEstimate ?? null, returnsPolicy: input.returnsPolicy ?? null,
        kind: input.kind, durationMinutes: input.durationMinutes ?? null, serviceLocation: input.serviceLocation ?? null,
        fulfillmentOptions: input.fulfillmentOptions ?? [], pickupNote: input.pickupNote ?? null, tags: [...new Set(input.tags ?? [])],
      }).returning({ id: products.id });
      await syncVariants(tx, p!.id, access.businessId, input.currency, input.variants);
      await syncImages(tx, p!.id, access.businessId, input.imageAssetIds);
      return p!.id;
    }).catch(skuConflict);
    await audit(db, req, { action: "product.created", targetType: "product", targetId: id, businessId: access.businessId, metadata: { status: input.status, policyStatus } });
    const [dto] = await loadProducts(db, [id], null);
    return reply.status(201).send({ product: dto });
  });

  // ── Studio: update ──
  app.patch("/products/:id", { schema: { tags: ["catalog"], params: idParam, body: updateProductSchema } }, async (req) => {
    const { p, access } = await loadOwned(req, req.params.id, "catalog.manage");
    const input = req.body;
    const currency = input.currency ?? p.currency;
    if (input.currency && input.currency !== p.currency && !input.variants) throw invalid("Changing currency requires re-entering prices.", [{ path: "currency", message: "Re-enter prices" }]);
    const nextStatus = input.status ?? p.status;
    const nextCheckout = input.checkoutUrl !== undefined ? input.checkoutUrl : p.checkoutUrl;
    // Kind rules are checked on the merged result, since a PATCH may change only some of the fields.
    const merged = {
      kind: input.kind ?? p.kind, durationMinutes: input.durationMinutes !== undefined ? input.durationMinutes : p.durationMinutes,
      serviceLocation: input.serviceLocation !== undefined ? input.serviceLocation : p.serviceLocation,
      fulfillmentOptions: input.fulfillmentOptions ?? p.fulfillmentOptions, pickupNote: input.pickupNote !== undefined ? input.pickupNote : p.pickupNote,
    };
    if (input.kind === "service" && p.kind !== "service") await requireFlag(db, "service_catalog", req.user);
    const kindIssues = catalogKindIssues(merged);
    if (kindIssues.length) throw invalid(kindIssues[0]!.message, kindIssues);
    if (nextStatus === "active" && merged.kind !== "service" && !nextCheckout) throw invalid("Add a checkout link before publishing.", [{ path: "checkoutUrl", message: "Required to publish" }]);
    const category = input.categorySlug ? await resolveCategory(input.categorySlug) : null;

    await db.transaction(async (tx) => {
      const patch: Partial<typeof products.$inferInsert> = {
        ...(input.title !== undefined && { title: input.title }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.currency !== undefined && { currency }),
        ...(input.status !== undefined && { status: input.status }),
        ...(input.checkoutUrl !== undefined && { checkoutUrl: input.checkoutUrl }),
        ...(input.shipsTo !== undefined && { shipsTo: input.shipsTo }),
        ...(input.deliveryEstimate !== undefined && { deliveryEstimate: input.deliveryEstimate }),
        ...(input.returnsPolicy !== undefined && { returnsPolicy: input.returnsPolicy }),
        ...(input.kind !== undefined && { kind: input.kind }),
        ...(input.durationMinutes !== undefined && { durationMinutes: input.durationMinutes }),
        ...(input.serviceLocation !== undefined && { serviceLocation: input.serviceLocation }),
        ...(input.fulfillmentOptions !== undefined && { fulfillmentOptions: input.fulfillmentOptions }),
        ...(input.pickupNote !== undefined && { pickupNote: input.pickupNote }),
        ...(input.tags !== undefined && { tags: [...new Set(input.tags)] }),
        ...(merged.kind === "service" && { shipsTo: null }),
      };
      if (category) {
        patch.categoryId = category.id;
        // Moving into a restricted category re-triggers review; a rejected product stays rejected.
        if (category.restricted && p.policyStatus === "approved") { patch.policyStatus = "pending_review"; patch.policyReason = `${category.name} products require review`; }
      }
      if (Object.keys(patch).length) await tx.update(products).set(patch).where(eq(products.id, p.id));
      if (input.variants) await syncVariants(tx, p.id, p.businessId, currency, input.variants);
      if (input.imageAssetIds) await syncImages(tx, p.id, p.businessId, input.imageAssetIds);
    }).catch(skuConflict);
    await audit(db, req, { action: input.status === "archived" ? "product.archived" : "product.updated", targetType: "product", targetId: p.id, businessId: access.businessId, metadata: { fields: Object.keys(input) } });
    const [dto] = await loadProducts(db, [p.id], null);
    return { product: dto };
  });

  // ── Studio: catalog list (all statuses) ──
  app.get("/businesses/:id/catalog", { schema: { tags: ["catalog"], params: idParam, querystring: listQuery } }, async (req) => {
    const access = await requireBusinessAccess(db, req, req.params.id);
    if (!access.permissions.has("catalog.manage") && !access.permissions.has("analytics.view") && !access.permissions.has("content.publish")) throw forbidden();
    const { q, status } = req.query;
    const rows = await db.select({ id: products.id }).from(products).where(and(
      eq(products.businessId, access.businessId),
      status === "all" ? ne(products.status, "archived") : status === "review" ? ne(products.policyStatus, "approved") : eq(products.status, status),
      q ? or(ilike(products.title, `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`), sql`exists (select 1 from ${productVariants} pv where pv.product_id = ${products.id} and pv.sku ilike ${`%${q}%`})`) : undefined,
    )).orderBy(desc(products.updatedAt)).limit(200);
    const items = await loadProducts(db, rows.map((r) => r.id), null);
    const counts = await db.select({ productId: videoProducts.productId, n: sql<number>`count(*)::int` }).from(videoProducts)
      .innerJoin(videos, eq(videos.id, videoProducts.videoId))
      .where(and(inArray(videoProducts.productId, rows.length ? rows.map((r) => r.id) : ["00000000-0000-0000-0000-000000000000"]), ne(videos.status, "deleted")))
      .groupBy(videoProducts.productId);
    return {
      data: items.map((p) => ({ ...p, taggedVideos: counts.find((c) => c.productId === p.id)?.n ?? 0 })),
      permissions: { canManage: access.permissions.has("catalog.manage") && access.business.status === "active" },
    };
  });

  // ── Studio: single product for editing ──
  app.get("/products/:id/manage", { schema: { tags: ["catalog"], params: idParam } }, async (req) => {
    const { p } = await loadOwned(req, req.params.id, null);
    const [dto] = await loadProducts(db, [p.id], null);
    return { product: dto };
  });

  // ── Public: product detail ──
  app.get("/products/:id", { schema: { tags: ["catalog"], params: idParam } }, async (req) => {
    const viewer = req.user;
    const [dto] = await loadProducts(db, [req.params.id], viewer?.country ?? null);
    if (!dto) throw notFound("Product");
    const [b] = await db.select({ status: businesses.status }).from(businesses).where(eq(businesses.id, dto.business.id));
    if (!isPublic(dto, b!.status)) {
      // Team members can preview drafts / items under review.
      const access = viewer ? await requireBusinessAccess(db, req, dto.business.id).catch(() => null) : null;
      if (!access) throw notFound("Product");
      return { product: publicProduct(dto), preview: true, videos: [] };
    }
    const tagged = await db.select({ id: videoProducts.videoId }).from(videoProducts).where(eq(videoProducts.productId, dto.id));
    const vrows = tagged.length
      ? await videoSelect(db).where(and(inArray(videos.id, tagged.map((t) => t.id)), publicEligibility(viewer, viewer?.country ?? null))).orderBy(desc(videos.publishedAt)).limit(12)
      : [];
    return { product: publicProduct(dto), videos: await hydrate(db, viewer, vrows) };
  });

  // ── Public: related products (same category or business, similar price band) ──
  app.get("/products/:id/related", { schema: { tags: ["catalog"], params: idParam } }, async (req) => {
    const [p] = await db.select().from(products).where(eq(products.id, req.params.id)).limit(1);
    if (!p) throw notFound("Product");
    const mid = p.minPriceMinor ?? 0;
    const rows = await db.select({ id: products.id }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId))
      .where(and(
        ne(products.id, p.id), eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active"),
        eq(products.currency, p.currency), or(eq(products.businessId, p.businessId), p.categoryId ? eq(products.categoryId, p.categoryId) : undefined),
      ))
      .orderBy(sql`(${products.businessId} = ${p.businessId}) desc`, sql`abs(coalesce(${products.minPriceMinor}, 0) - ${mid})`)
      .limit(8);
    return { data: (await loadProducts(db, rows.map((r) => r.id), req.user?.country ?? null)).map(publicProduct) };
  });

  // ── Public: business shop ──
  app.get("/businesses/:id/products", { schema: { tags: ["catalog"], params: idParam } }, async (req) => {
    const rows = await db.select({ id: products.id }).from(products).innerJoin(businesses, eq(businesses.id, products.businessId))
      .where(and(eq(products.businessId, req.params.id), eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active")))
      .orderBy(desc(products.onSale), desc(products.updatedAt)).limit(100);
    return { data: (await loadProducts(db, rows.map((r) => r.id), req.user?.country ?? null)).map(publicProduct) };
  });

  // ── Tracking: product views and video product-card taps ──
  app.post("/products/:id/views", { config: { rateLimit: { max: 90, timeWindow: "1 minute" } }, schema: { tags: ["catalog"], params: idParam, body: z.object({ source: z.enum(["page", "video"]).default("page") }) } }, async (req, reply) => {
    const [p] = await db.select({ id: products.id, status: products.status }).from(products).where(eq(products.id, req.params.id)).limit(1);
    if (!p || p.status !== "active") throw notFound("Product");
    const unique = await markUnique(db, "product", p.id, viewerKey(req, config.sessionSecret));
    await bumpProduct(db, p.id, req.body.source === "video" ? { videoTaps: 1 } : { views: 1, uniqueViewers: unique });
    return reply.status(202).send({ ok: true });
  });

  // ── Outbound checkout click: records the click and returns the merchant URL with attribution parameters ──
  app.post("/products/:id/outbound", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["catalog"], params: idParam, body: z.object({ variantId: z.string().uuid().optional(), affCode: z.string().trim().toUpperCase().max(24).optional(), adClickId: z.string().trim().regex(AD_CLICK_ID).optional() }) } }, async (req) => {
    const [dto] = await loadProducts(db, [req.params.id], req.user?.country ?? null);
    if (!dto || !dto.checkoutUrl) throw notFound("Product");
    const [b] = await db.select({ status: businesses.status }).from(businesses).where(eq(businesses.id, dto.business.id));
    if (!isPublic(dto, b!.status)) throw notFound("Product");
    if (!dto.availability.available) throw invalid(dto.availability.reason === "out_of_stock" ? "This product is out of stock." : "This product doesn't ship to your country.");
    const variant = req.body.variantId ? dto.variants.find((v) => v.id === req.body.variantId) : undefined;
    if (req.body.variantId && (!variant || !variant.available)) throw invalid("That option isn't available.");
    const url = new URL(dto.checkoutUrl);
    if (url.protocol !== "https:") throw notFound("Product");
    url.searchParams.set("utm_source", "vybe");
    url.searchParams.set("utm_medium", "social");
    url.searchParams.set("utm_campaign", "product");
    if (variant) url.searchParams.set("vybe_sku", variant.sku);
    // X3: an approved affiliate code for this business (and product, if the offer is limited) goes to the merchant,
    // with the click time, so the merchant's signed postback can attribute the sale.
    if (req.body.affCode) {
      const [aff] = await db.select({ l: affiliateLinks, o: affiliateOffers }).from(affiliateLinks).innerJoin(affiliateOffers, eq(affiliateOffers.id, affiliateLinks.offerId))
        .where(and(eq(affiliateLinks.code, req.body.affCode), eq(affiliateLinks.businessId, dto.business.id), eq(affiliateLinks.status, "approved"), eq(affiliateOffers.status, "active")));
      if (aff && (aff.o.productIds.length === 0 || aff.o.productIds.includes(dto.id))) {
        url.searchParams.set("vybe_aff", aff.l.code);
        url.searchParams.set("vybe_click", new Date().toISOString());
      }
    }
    // X5: a click id from this business's sponsored placement goes to the merchant, so a purchase can be reported back.
    if (req.body.adClickId) {
      const [click] = await db.select({ id: adClicks.clickId }).from(adClicks).where(and(eq(adClicks.clickId, req.body.adClickId), eq(adClicks.businessId, dto.business.id)));
      if (click) url.searchParams.set("vybe_adclick", click.id);
    }
    await bumpProduct(db, dto.id, { outboundClicks: 1 });
    return { url: url.toString() };
  });

  // ── Video product tags ──
  app.put("/videos/:id/products", { schema: { tags: ["catalog"], params: idParam, body: tagProductsSchema } }, async (req) => {
    requireUser(req);
    const [v] = await db.select().from(videos).where(eq(videos.id, req.params.id)).limit(1);
    if (!v || v.status === "deleted" || !v.businessId) throw notFound("Video");
    const access = await requireBusinessAccess(db, req, v.businessId);
    if (!access.permissions.has("content.manage") && !(v.ownerUserId === req.user!.id && access.permissions.has("content.publish"))) throw notFound("Video");
    await db.transaction((tx) => setVideoTags(tx, v.id, v.businessId, req.body.productIds));
    await audit(db, req, { action: "video.products_tagged", targetType: "video", targetId: v.id, businessId: v.businessId, metadata: { count: req.body.productIds.length } });
    return { productIds: req.body.productIds };
  });
};
