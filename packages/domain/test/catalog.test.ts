import { describe, expect, it } from "vitest";
import { availabilityFor, createProductSchema, formatMoney, fromMinor, pctChange, priceSummary, toMinor } from "../src";

describe("money", () => {
  it("parses decimal strings to minor units exactly", () => {
    expect(toMinor("24.99", "USD")).toBe(2499);
    expect(toMinor("0.1", "GBP")).toBe(10);
    expect(toMinor("8500", "PKR")).toBe(850000);
    expect(toMinor("19.5", "EUR")).toBe(1950);
    expect(toMinor("1.234", "USD")).toBeNull(); // too many decimals
    expect(toMinor("-5", "USD")).toBeNull();
    expect(toMinor("1e3", "USD")).toBeNull();
    expect(toMinor("10", "XXX")).toBeNull();
  });
  it("round-trips and formats", () => {
    expect(fromMinor(2499, "USD")).toBe("24.99");
    expect(fromMinor(5, "USD")).toBe("0.05");
    expect(formatMoney(24900, "USD")).toBe("$249.00");
    expect(formatMoney(3500, "AED")).toMatch(/35\.00/);
  });
});

describe("price summary & availability", () => {
  const v = (priceMinor: number, compareAtMinor: number | null = null, inventory: number | null = 5) => ({ priceMinor, compareAtMinor, inventory });
  it("computes range and discount", () => {
    expect(priceSummary([v(1000), v(1500, 2000)])).toEqual({ min: 1000, max: 1500, onSale: true, maxDiscountPct: 25 });
    expect(priceSummary([])).toBeNull();
  });
  it("explains why a product can't be bought", () => {
    const p = { shipsTo: ["AE"], status: "active" };
    expect(availabilityFor(p, [v(1000)], "AE")).toEqual({ available: true, reason: null });
    expect(availabilityFor(p, [v(1000)], "US").reason).toBe("not_shipping_to_country");
    expect(availabilityFor(p, [v(1000, null, 0)], "AE").reason).toBe("out_of_stock");
    expect(availabilityFor({ ...p, status: "draft" }, [v(1000)], "AE").reason).toBe("unavailable");
    expect(availabilityFor({ shipsTo: null, status: "active" }, [v(1000, null, null)], "BR").available).toBe(true); // untracked stock
  });
});

describe("product schema", () => {
  const base = { title: "Trail Shell", currency: "USD", checkoutUrl: "https://shop.example/x", variants: [{ title: "M", sku: "TS-M", price: "249.00" }] };
  it("accepts a valid product", () => {
    expect(createProductSchema.safeParse(base).success).toBe(true);
  });
  it("rejects duplicate SKUs (case-insensitive) and bad compare-at prices", () => {
    const dup = createProductSchema.safeParse({ ...base, variants: [{ title: "M", sku: "ts-m", price: "1" }, { title: "L", sku: "TS-M", price: "1" }] });
    expect(dup.success).toBe(false);
    const cmp = createProductSchema.safeParse({ ...base, variants: [{ title: "M", sku: "A", price: "20", compareAtPrice: "15" }] });
    expect(cmp.success).toBe(false);
  });
  it("requires an https checkout link to publish", () => {
    expect(createProductSchema.safeParse({ ...base, checkoutUrl: undefined, status: "active" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, checkoutUrl: "http://shop.example" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, checkoutUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, checkoutUrl: undefined, status: "draft" }).success).toBe(true);
  });
});

describe("pctChange", () => {
  it("handles zero baselines", () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(0, 0)).toBe(0);
    expect(pctChange(10, 0)).toBeNull();
  });
});
