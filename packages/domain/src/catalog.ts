import { z } from "zod";
import { COUNTRY_CODES } from "./countries";

// ───────────────────────────── Money ─────────────────────────────

/** ISO 4217 minor-unit exponents for supported currencies. */
export const CURRENCY_EXPONENT: Record<string, number> = {
  USD: 2, GBP: 2, EUR: 2, AED: 2, PKR: 2, INR: 2, BRL: 2, JPY: 0, KWD: 3,
};
export const SUPPORTED_CURRENCIES = ["USD", "GBP", "EUR", "AED", "PKR", "INR", "BRL"] as const;
export type Currency = (typeof SUPPORTED_CURRENCIES)[number];

/** Convert a decimal string ("12.50") to integer minor units without floating-point error. */
export function toMinor(amount: string, currency: string): number | null {
  const exp = CURRENCY_EXPONENT[currency];
  if (exp === undefined) return null;
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > exp) return null;
  return Number(m[1]) * 10 ** exp + Number(frac.padEnd(exp, "0") || "0");
}

export function fromMinor(minor: number, currency: string): string {
  const exp = CURRENCY_EXPONENT[currency] ?? 2;
  if (exp === 0) return String(minor);
  const s = String(Math.abs(minor)).padStart(exp + 1, "0");
  return `${minor < 0 ? "-" : ""}${s.slice(0, -exp)}.${s.slice(-exp)}`;
}

export function formatMoney(minor: number, currency: string, locale = "en"): string {
  const exp = CURRENCY_EXPONENT[currency] ?? 2;
  return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: exp, maximumFractionDigits: exp }).format(minor / 10 ** exp);
}

// ───────────────────────────── Products ─────────────────────────────

export const PRODUCT_STATUSES = ["draft", "active", "archived"] as const;
export const CATALOG_KINDS = ["product", "service"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const SERVICE_LOCATIONS = ["at_business", "at_customer", "online"] as const;
export const SERVICE_LOCATION_LABELS: Record<(typeof SERVICE_LOCATIONS)[number], string> = { at_business: "At the business", at_customer: "At your location", online: "Online" };
export const FULFILLMENT_OPTIONS = ["shipping", "pickup", "digital"] as const;
export const FULFILLMENT_OPTION_LABELS: Record<(typeof FULFILLMENT_OPTIONS)[number], string> = { shipping: "Shipping", pickup: "Pickup", digital: "Digital delivery" };
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export interface VariantLike { priceMinor: number; compareAtMinor: number | null; inventory: number | null; status?: string }

/** Price range over sellable variants, and whether any is discounted (compare-at above price). */
export function priceSummary(variants: VariantLike[]) {
  const live = variants.filter((v) => v.status !== "archived");
  if (live.length === 0) return null;
  const prices = live.map((v) => v.priceMinor);
  const onSale = live.filter((v) => v.compareAtMinor !== null && v.compareAtMinor > v.priceMinor);
  const maxDiscountPct = onSale.reduce((m, v) => Math.max(m, Math.round((1 - v.priceMinor / v.compareAtMinor!) * 100)), 0);
  return { min: Math.min(...prices), max: Math.max(...prices), onSale: onSale.length > 0, maxDiscountPct };
}

/** Stock: null inventory means "not tracked" (treated as available). */
export function inStock(variants: VariantLike[]) {
  return variants.some((v) => v.status !== "archived" && (v.inventory === null || v.inventory > 0));
}

/**
 * Can a viewer in `country` buy this product? Null shipping list = ships everywhere the platform operates.
 * Returns a reason so the UI can explain *why* it isn't available.
 */
export function availabilityFor(product: { shipsTo: string[] | null; status: string; kind?: string; serviceLocation?: string | null }, variants: VariantLike[], country: string | null) {
  if (product.status !== "active") return { available: false as const, reason: "unavailable" as const };
  // Services aren't shipped or stocked; availability is about the business's calendar (bookings arrive in X2).
  if (product.kind === "service") return { available: true as const, reason: null };
  if (!inStock(variants)) return { available: false as const, reason: "out_of_stock" as const };
  if (product.shipsTo && country && !product.shipsTo.includes(country)) return { available: false as const, reason: "not_shipping_to_country" as const };
  return { available: true as const, reason: null };
}

const url = z.string().trim().url("Enter a full URL including https://").max(500).refine((v) => /^https:\/\//i.test(v), "Checkout links must use https://");
const money = z.string().trim().regex(/^\d{1,9}(\.\d{1,3})?$/, "Enter a price like 24.99");

export const variantInputSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Name this option").max(80),
  sku: z.string().trim().min(1, "SKU is required").max(64).regex(/^[A-Za-z0-9._-]+$/, "Letters, numbers, dot, dash and underscore only"),
  price: money,
  compareAtPrice: money.nullable().optional(),
  inventory: z.number().int().min(0).max(10_000_000).nullable().optional(),
  attributes: z.record(z.string().max(30), z.string().max(60)).refine((a) => Object.keys(a).length <= 5, "Up to 5 attributes").optional(),
});
export type VariantInput = z.infer<typeof variantInputSchema>;

const productBase = z.object({
  title: z.string().trim().min(2, "Title is too short").max(120),
  description: z.string().trim().max(5000).default(""),
  categorySlug: z.string().min(1).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES),
  checkoutUrl: url.nullable().optional(),
  shipsTo: z.array(z.enum(COUNTRY_CODES)).max(50).nullable().optional(),
  deliveryEstimate: z.string().trim().max(80).nullable().optional(),
  returnsPolicy: z.string().trim().max(1000).nullable().optional(),
  imageAssetIds: z.array(z.string().uuid()).max(8, "Up to 8 images").default([]),
  status: z.enum(["draft", "active"]).default("draft"),
  kind: z.enum(CATALOG_KINDS).default("product"),
  durationMinutes: z.number().int().min(5, "At least 5 minutes").max(24 * 60, "Up to 24 hours").nullable().optional(),
  serviceLocation: z.enum(SERVICE_LOCATIONS).nullable().optional(),
  fulfillmentOptions: z.array(z.enum(FULFILLMENT_OPTIONS)).max(3).optional(),
  pickupNote: z.string().trim().max(200).nullable().optional(),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30).regex(/^[\p{L}\p{N} &'-]+$/u, "Tags use letters, numbers, spaces and - only")).max(10, "Up to 10 tags").optional(),
});

/** Kind-specific rules shared by create and update (update checks the merged result on the server). */
export function catalogKindIssues(p: { kind?: string; durationMinutes?: number | null; serviceLocation?: string | null; fulfillmentOptions?: string[]; shipsTo?: string[] | null; pickupNote?: string | null }) {
  const issues: { path: string; message: string }[] = [];
  if (p.kind === "service") {
    if (!p.durationMinutes) issues.push({ path: "durationMinutes", message: "Services need a duration" });
    if (!p.serviceLocation) issues.push({ path: "serviceLocation", message: "Choose where the service happens" });
    if (p.fulfillmentOptions?.length) issues.push({ path: "fulfillmentOptions", message: "Services aren't shipped or picked up" });
  } else {
    if (p.durationMinutes || p.serviceLocation) issues.push({ path: "durationMinutes", message: "Only services have a duration and location" });
    if (p.fulfillmentOptions?.includes("pickup") && !p.pickupNote) issues.push({ path: "pickupNote", message: "Tell buyers where and when to pick up" });
  }
  return issues;
}

function checkVariants(variants: VariantInput[], ctx: z.RefinementCtx) {
  const skus = new Set<string>();
  variants.forEach((v, i) => {
    const key = v.sku.toLowerCase();
    if (skus.has(key)) ctx.addIssue({ code: "custom", path: ["variants", i, "sku"], message: "Each option needs a unique SKU" });
    skus.add(key);
    if (v.compareAtPrice != null && Number(v.compareAtPrice) <= Number(v.price)) {
      ctx.addIssue({ code: "custom", path: ["variants", i, "compareAtPrice"], message: "“Was” price must be higher than the price" });
    }
  });
}

export const createProductSchema = productBase
  .extend({ variants: z.array(variantInputSchema).min(1, "Add at least one option").max(50) })
  .superRefine((p, ctx) => {
    checkVariants(p.variants, ctx);
    for (const i of catalogKindIssues(p)) ctx.addIssue({ code: "custom", path: [i.path], message: i.message });
    // Products sell on the merchant's site; services can be arranged by message (booking arrives in X2).
    if (p.status === "active" && p.kind !== "service" && !p.checkoutUrl) ctx.addIssue({ code: "custom", path: ["checkoutUrl"], message: "Add a checkout link before publishing" });
  });
export type CreateProductInput = z.input<typeof createProductSchema>;

export const updateProductSchema = productBase
  .partial()
  .extend({
    status: z.enum(PRODUCT_STATUSES).optional(),
    variants: z.array(variantInputSchema).min(1).max(50).optional(),
  })
  .superRefine((p, ctx) => { if (p.variants) checkVariants(p.variants, ctx); });
export type UpdateProductInput = z.input<typeof updateProductSchema>;

export const tagProductsSchema = z.object({ productIds: z.array(z.string().uuid()).max(5, "Tag up to 5 products") });

export const ANALYTICS_RANGES = [7, 28, 90] as const;
export const analyticsQuerySchema = z.object({ days: z.coerce.number().refine((d) => (ANALYTICS_RANGES as readonly number[]).includes(d), "Use 7, 28 or 90").default(28) });

/** Minimum cohort size before an audience breakdown is shown (privacy threshold). */
export const MIN_COHORT = 5;

/** Percentage change, null when there's no baseline. */
export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}
