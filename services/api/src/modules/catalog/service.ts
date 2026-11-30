import {
  businesses, categories, mediaAssets, productImages, productVariants, products, videoProducts, type Db, type Product, type ProductVariant,
} from "@vybe/db";
import { availabilityFor, priceSummary, toMinor, type VariantInput } from "@vybe/domain";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { invalid } from "../../lib/errors";
import { mediaUrl } from "../../lib/media-url";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

export function variantDto(v: ProductVariant) {
  return {
    id: v.id, title: v.title, sku: v.sku, priceMinor: v.priceMinor, compareAtMinor: v.compareAtMinor, inventory: v.inventory,
    attributes: v.attributes, available: v.status !== "archived" && (v.inventory === null || v.inventory > 0),
  };
}

/** Load full product views (variants, images, business, category) for a set of ids, preserving order. */
export async function loadProducts(db: Db, ids: string[], viewerCountry: string | null) {
  if (!ids.length) return [];
  const [rows, variants, images] = await Promise.all([
    db.select({ p: products, b: businesses, c: categories }).from(products)
      .innerJoin(businesses, eq(businesses.id, products.businessId))
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .where(inArray(products.id, ids)),
    db.select().from(productVariants).where(and(inArray(productVariants.productId, ids), ne(productVariants.status, "archived"))).orderBy(asc(productVariants.position)),
    db.select().from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.position)),
  ]);
  const order = new Map(ids.map((id, i) => [id, i]));
  return rows
    .sort((a, b) => order.get(a.p.id)! - order.get(b.p.id)!)
    .map(({ p, b, c }) => {
      const vs = variants.filter((v) => v.productId === p.id);
      const imgs = images.filter((i) => i.productId === p.id);
      return {
        id: p.id, title: p.title, description: p.description, currency: p.currency, status: p.status,
        policyStatus: p.policyStatus, policyReason: p.policyReason,
        price: priceSummary(vs),
        images: imgs.map((i) => ({ assetId: i.mediaAssetId, url: mediaUrl(i.mediaAssetId) })),
        variants: vs.map(variantDto),
        checkoutUrl: p.checkoutUrl,
        shipsTo: p.shipsTo, deliveryEstimate: p.deliveryEstimate, returnsPolicy: p.returnsPolicy,
        kind: p.kind as "product" | "service", durationMinutes: p.durationMinutes, serviceLocation: p.serviceLocation as "at_business" | "at_customer" | "online" | null,
        fulfillmentOptions: p.fulfillmentOptions as ("shipping" | "pickup" | "digital")[], pickupNote: p.pickupNote, tags: p.tags,
        booking: p.kind === "service" ? { bookable: p.bookable, bufferMinutes: p.bufferMinutes, minNoticeHours: p.minNoticeHours, maxAdvanceDays: p.maxAdvanceDays, cancelHours: p.cancelHours, autoConfirm: p.autoConfirm } : null,
        availability: availabilityFor(p, vs, viewerCountry),
        category: c ? { slug: c.slug, name: c.name } : null,
        business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, verificationStatus: b.verificationStatus, country: b.country },
        createdAt: p.createdAt, updatedAt: p.updatedAt,
      };
    });
}
export type ProductDto = Awaited<ReturnType<typeof loadProducts>>[number];

/** Strip merchant-only fields for public responses. */
export function publicProduct(p: ProductDto) {
  const { checkoutUrl, policyReason, ...rest } = p;
  void checkoutUrl; void policyReason;
  return { ...rest, variants: rest.variants.map(({ sku, inventory, ...v }) => { void sku; void inventory; return v; }) };
}

/** Is the product visible to the public? */
export function isPublic(p: Pick<Product, "status" | "policyStatus">, businessStatus: string) {
  return p.status === "active" && p.policyStatus === "approved" && businessStatus === "active";
}

/** Upsert variants by id; variants not present are archived (keeps order history intact). */
export async function syncVariants(tx: Tx, productId: string, businessId: string, currency: string, inputs: VariantInput[]) {
  const existing = await tx.select().from(productVariants).where(eq(productVariants.productId, productId));
  // Resolve each input to an existing variant: by id, else by SKU (case-insensitive) among live variants.
  const matches = inputs.map((v, position) => {
    if (v.id) {
      const m = existing.find((e) => e.id === v.id);
      if (!m) throw invalid("Unknown variant", [{ path: `variants.${position}.id`, message: "Not part of this product" }]);
      return m;
    }
    return existing.find((e) => e.status !== "archived" && e.sku.toLowerCase() === v.sku.toLowerCase());
  });
  const matchedIds = new Set(matches.filter(Boolean).map((m) => m!.id));
  // Archive removed variants first so their SKUs are free before any inserts.
  for (const e of existing) if (!matchedIds.has(e.id) && e.status !== "archived") {
    await tx.update(productVariants).set({ status: "archived" }).where(eq(productVariants.id, e.id));
  }
  for (const [position, v] of inputs.entries()) {
    const priceMinor = toMinor(v.price, currency);
    const compareAtMinor = v.compareAtPrice ? toMinor(v.compareAtPrice, currency) : null;
    if (priceMinor === null || (v.compareAtPrice && compareAtMinor === null)) {
      throw invalid(`Price for “${v.title}” has too many decimal places for ${currency}`, [{ path: `variants.${position}.price`, message: "Invalid price" }]);
    }
    const values = {
      title: v.title, sku: v.sku, priceMinor, compareAtMinor, inventory: v.inventory ?? null, attributes: v.attributes ?? {}, position, status: "active",
    };
    const match = matches[position];
    if (match) await tx.update(productVariants).set(values).where(eq(productVariants.id, match.id));
    else await tx.insert(productVariants).values({ productId, businessId, ...values });
  }
  const live = await tx.select().from(productVariants).where(and(eq(productVariants.productId, productId), ne(productVariants.status, "archived")));
  const summary = priceSummary(live);
  await tx.update(products).set({ minPriceMinor: summary?.min ?? null, maxPriceMinor: summary?.max ?? null, onSale: summary?.onSale ?? false }).where(eq(products.id, productId));
}

/** Images must be ready image uploads belonging to this business. */
export async function syncImages(tx: Tx, productId: string, businessId: string, assetIds: string[]) {
  const unique = [...new Set(assetIds)];
  if (unique.length) {
    const assets = await tx.select().from(mediaAssets).where(inArray(mediaAssets.id, unique));
    for (const id of unique) {
      const a = assets.find((x) => x.id === id);
      if (!a || a.kind !== "image" || a.status !== "ready" || a.businessId !== businessId) {
        throw invalid("One of the images isn't a finished upload for this business", [{ path: "imageAssetIds", message: "Invalid image" }]);
      }
    }
  }
  await tx.delete(productImages).where(eq(productImages.productId, productId));
  if (unique.length) await tx.insert(productImages).values(unique.map((mediaAssetId, position) => ({ productId, mediaAssetId, position })));
}

/** Products tagged on a set of videos (public-eligible products only). */
export async function taggedProducts(db: Db, videoIds: string[], viewerCountry: string | null) {
  if (!videoIds.length) return new Map<string, ReturnType<typeof publicProduct>[]>();
  const tags = await db.select({ videoId: videoProducts.videoId, productId: videoProducts.productId, position: videoProducts.position })
    .from(videoProducts).innerJoin(products, eq(products.id, videoProducts.productId)).innerJoin(businesses, eq(businesses.id, products.businessId))
    .where(and(inArray(videoProducts.videoId, videoIds), eq(products.status, "active"), eq(products.policyStatus, "approved"), eq(businesses.status, "active")))
    .orderBy(asc(videoProducts.position));
  const full = await loadProducts(db, [...new Set(tags.map((t) => t.productId))], viewerCountry);
  const byId = new Map(full.map((p) => [p.id, publicProduct(p)]));
  const out = new Map<string, ReturnType<typeof publicProduct>[]>();
  for (const t of tags) {
    const p = byId.get(t.productId);
    if (p) out.set(t.videoId, [...(out.get(t.videoId) ?? []), p]);
  }
  return out;
}

/** Replace a video's product tags. Products must belong to the video's business and be active. */
export async function setVideoTags(tx: Tx, videoId: string, businessId: string | null, productIds: string[]) {
  const unique = [...new Set(productIds)];
  if (unique.length && !businessId) throw invalid("Only business videos can tag products.");
  if (unique.length) {
    const rows = await tx.select({ id: products.id, businessId: products.businessId, status: products.status }).from(products).where(inArray(products.id, unique));
    if (rows.length !== unique.length || rows.some((r) => r.businessId !== businessId || r.status === "archived")) {
      throw invalid("You can only tag your own business's products.", [{ path: "productIds", message: "Invalid product" }]);
    }
  }
  await tx.delete(videoProducts).where(eq(videoProducts.videoId, videoId));
  if (unique.length) await tx.insert(videoProducts).values(unique.map((productId, position) => ({ videoId, productId, position })));
}
