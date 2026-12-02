import { describe, expect, it } from "vitest";
import {
  activeLevels, availabilityFor, canSupport, createProductSchema, customerCanEscalate, evaluateFlag, legacyVerified, localeForCountry, negotiateLocale,
  openSupportCaseSchema, rolloutBucket, statusAfterReply, supportReference, SUPPORT_TRANSITIONS, verificationRequestSchema,
} from "../src";

describe("feature flags", () => {
  const anon = { subject: null, staff: false, country: "AE" };
  const user = { subject: "u1", staff: false, country: "AE" };
  const staff = { subject: "s1", staff: true, country: "AE" };

  it("uses the code default when there is no override", () => {
    expect(evaluateFlag("support_center", null, anon)).toBe(true);
  });
  it("off, staff and on states", () => {
    expect(evaluateFlag("support_center", { state: "off", percentage: 0, countries: null }, staff)).toBe(false);
    expect(evaluateFlag("support_center", { state: "staff", percentage: 0, countries: null }, user)).toBe(false);
    expect(evaluateFlag("support_center", { state: "staff", percentage: 0, countries: null }, staff)).toBe(true);
  });
  it("percentage rollouts are stable per person and roughly proportional", () => {
    const row = { state: "percentage", percentage: 30, countries: null };
    expect(evaluateFlag("support_center", row, user)).toBe(evaluateFlag("support_center", row, user));
    expect(evaluateFlag("support_center", row, anon)).toBe(false);
    let on = 0;
    for (let i = 0; i < 2000; i++) if (rolloutBucket("support_center", `user-${i}`) < 30) on++;
    expect(on / 2000).toBeGreaterThan(0.25);
    expect(on / 2000).toBeLessThan(0.35);
  });
  it("country lists limit who sees it (staff still can, unless off)", () => {
    const row = { state: "on", percentage: 0, countries: ["GB"] };
    expect(evaluateFlag("support_center", row, user)).toBe(false);
    expect(evaluateFlag("support_center", row, { ...user, country: "GB" })).toBe(true);
    expect(evaluateFlag("support_center", row, staff)).toBe(true);
  });
});

describe("locales", () => {
  it("negotiates from Accept-Language by quality", () => {
    expect(negotiateLocale("fr-FR,ar;q=0.8,en;q=0.5")).toBe("ar");
    expect(negotiateLocale("ur-PK")).toBe("ur");
    expect(negotiateLocale("de")).toBe("en");
    expect(negotiateLocale(undefined)).toBe("en");
  });
  it("starts people in their country's main language", () => {
    expect(localeForCountry("AE")).toBe("ar");
    expect(localeForCountry("sa")).toBe("ar");
    expect(localeForCountry("PK")).toBe("ur");
    expect(localeForCountry("IL")).toBe("he");
    expect(localeForCountry("GB")).toBe("en");
    expect(localeForCountry("BR")).toBe("en");
    expect(localeForCountry(null)).toBe("en");
  });
});

describe("support cases", () => {
  it("every action lists who may take it", () => {
    for (const t of Object.values(SUPPORT_TRANSITIONS)) expect(t.by.length).toBeGreaterThan(0);
  });
  it("customers can't resolve; businesses can't reopen", () => {
    expect(canSupport("resolve", "awaiting_business", "customer")).toBe(false);
    expect(canSupport("resolve", "awaiting_business", "business")).toBe(true);
    expect(canSupport("reopen", "resolved", "business")).toBe(false);
    expect(canSupport("reopen", "resolved", "customer")).toBe(true);
    expect(canSupport("reply", "closed", "customer")).toBe(false);
  });
  it("replies pass the case to the other party", () => {
    expect(statusAfterReply("awaiting_customer", "customer", "business")).toBe("awaiting_business");
    expect(statusAfterReply("awaiting_business", "business", "business")).toBe("awaiting_customer");
    expect(statusAfterReply("awaiting_customer", "customer", "platform")).toBe("open");
    expect(statusAfterReply("escalated", "customer", "business")).toBe("escalated");
  });
  it("customers escalate only after the business's window or its answer", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const later = new Date("2026-12-02T12:00:00Z");
    const past = new Date("2026-11-30T12:00:00Z");
    expect(customerCanEscalate({ status: "awaiting_business", responsibility: "business", respondBy: later }, now)).toBe(false);
    expect(customerCanEscalate({ status: "awaiting_business", responsibility: "business", respondBy: past }, now)).toBe(true);
    expect(customerCanEscalate({ status: "awaiting_customer", responsibility: "business", respondBy: later }, now)).toBe(true);
    expect(customerCanEscalate({ status: "open", responsibility: "platform", respondBy: past }, now)).toBe(false);
  });
  it("references avoid look-alike characters", () => {
    for (let i = 0; i < 200; i++) expect(supportReference()).toMatch(/^VB-[2-9A-HJKMNP-Z]{6}$/);
  });
  it("needs a real description", () => {
    expect(openSupportCaseSchema.safeParse({ category: "prize", subject: "Code", description: "short" }).success).toBe(false);
  });
});

describe("verification levels", () => {
  it("only verified, unexpired checks count", () => {
    const now = new Date("2026-12-01");
    const active = activeLevels([
      { level: "contact", status: "verified", expiresAt: new Date("2027-01-01") },
      { level: "identity", status: "verified", expiresAt: new Date("2026-11-01") },
      { level: "registration", status: "pending", expiresAt: null },
    ], now);
    expect([...active]).toEqual(["contact"]);
    expect(legacyVerified(active)).toBe(false);
  });
  it("document levels require uploads", () => {
    expect(verificationRequestSchema.safeParse({ level: "registration", legalName: "Acme Ltd", registrationNumber: "123", registrationCountry: "gb", documentAssetIds: [] }).success).toBe(false);
    const ok = verificationRequestSchema.safeParse({ level: "registration", legalName: "Acme Ltd", registrationNumber: "123", registrationCountry: "gb", documentAssetIds: ["00000000-0000-4000-8000-000000000000"] });
    expect(ok.success && ok.data.level === "registration" && ok.data.registrationCountry).toBe("GB");
  });
});

describe("services in the catalog", () => {
  const base = { title: "Haircut", currency: "GBP", variants: [{ title: "Standard", sku: "CUT-1", price: "25" }] };
  it("services need a duration and location, and can publish without a checkout link", () => {
    expect(createProductSchema.safeParse({ ...base, kind: "service" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, kind: "service", durationMinutes: 45, serviceLocation: "at_business", status: "active" }).success).toBe(true);
  });
  it("products still need a checkout link to publish, and pickup needs instructions", () => {
    expect(createProductSchema.safeParse({ ...base, status: "active" }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, fulfillmentOptions: ["pickup"] }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...base, durationMinutes: 30 }).success).toBe(false);
  });
  it("services are available regardless of stock or shipping", () => {
    expect(availabilityFor({ status: "active", shipsTo: ["AE"], kind: "service" }, [{ inventory: 0, status: "active" } as never], "GB").available).toBe(true);
  });
});
