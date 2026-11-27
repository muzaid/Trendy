import { describe, expect, it } from "vitest";
import {
  ageOn, canAssignRole, canRemoveMember, effectivePermissions, evaluateAccountAgeGate, hasPermission,
  registerSchema, slugify,
} from "../src";

describe("age gate", () => {
  const now = new Date("2026-06-15T12:00:00Z");
  it("computes age respecting birthdays", () => {
    expect(ageOn(new Date("2000-06-15"), now)).toBe(26);
    expect(ageOn(new Date("2000-06-16"), now)).toBe(25);
  });
  it("blocks users under the country minimum", () => {
    expect(evaluateAccountAgeGate(new Date("2014-01-01"), "US", now)).toMatchObject({ allowed: false, reason: "under_min_age" });
    // Germany requires 16 in the seed config
    expect(evaluateAccountAgeGate(new Date("2011-01-01"), "DE", now)).toMatchObject({ allowed: false, reason: "under_min_age" });
    expect(evaluateAccountAgeGate(new Date("2011-01-01"), "US", now)).toMatchObject({ allowed: true, competitionEligible: false });
  });
  it("flags adults as competition-eligible", () => {
    expect(evaluateAccountAgeGate(new Date("1990-01-01"), "GB", now)).toMatchObject({ allowed: true, competitionEligible: true });
  });
  it("rejects unsupported countries and impossible dates", () => {
    expect(evaluateAccountAgeGate(new Date("1990-01-01"), "ZZ", now)).toMatchObject({ allowed: false, reason: "unsupported_country" });
    expect(evaluateAccountAgeGate(new Date("2030-01-01"), "US", now)).toMatchObject({ allowed: false, reason: "invalid_birth_date" });
    expect(evaluateAccountAgeGate(new Date("1800-01-01"), "US", now)).toMatchObject({ allowed: false, reason: "invalid_birth_date" });
  });
});

describe("business permissions", () => {
  it("gives owners everything and analysts only analytics", () => {
    expect(effectivePermissions("owner").has("business.billing.manage")).toBe(true);
    expect([...effectivePermissions("analyst")]).toEqual(["analytics.view"]);
  });
  it("admins cannot manage billing even via override", () => {
    expect(hasPermission({ role: "admin", permissionOverrides: { grant: ["business.billing.manage"] } }, "business.billing.manage")).toBe(false);
  });
  it("applies grants and revokes for non-owners", () => {
    const m = { role: "content_editor" as const, permissionOverrides: { grant: ["catalog.manage" as const], revoke: ["analytics.view" as const] } };
    expect(hasPermission(m, "catalog.manage")).toBe(true);
    expect(hasPermission(m, "analytics.view")).toBe(false);
  });
  it("owner permissions cannot be revoked", () => {
    expect(hasPermission({ role: "owner", permissionOverrides: { revoke: ["business.members.manage"] } }, "business.members.manage")).toBe(true);
  });
  it("no membership means no permission", () => {
    expect(hasPermission(null, "analytics.view")).toBe(false);
  });
  it("prevents privilege escalation", () => {
    expect(canAssignRole("owner", "admin")).toBe(true);
    expect(canAssignRole("admin", "admin")).toBe(false);
    expect(canAssignRole("admin", "manager")).toBe(true);
    expect(canAssignRole("admin", "analyst", "admin")).toBe(false);
    expect(canAssignRole("manager", "analyst")).toBe(true);
    expect(canAssignRole("owner", "owner")).toBe(false);
    expect(canAssignRole("owner", "admin", "owner")).toBe(false);
  });
  it("controls member removal by rank", () => {
    expect(canRemoveMember("owner", "admin")).toBe(true);
    expect(canRemoveMember("admin", "admin")).toBe(false);
    expect(canRemoveMember("admin", "owner")).toBe(false);
    expect(canRemoveMember("manager", "analyst")).toBe(true);
  });
});

describe("schemas", () => {
  const base = {
    email: "  Amira@Example.com ", password: "correcthorse42", displayName: "Amira K", handle: "amira.k",
    birthDate: "1995-04-02", country: "AE", acceptTerms: true,
  };
  it("normalises email and handle", () => {
    const r = registerSchema.parse({ ...base, handle: "Amira.K" });
    expect(r.email).toBe("amira@example.com");
    expect(r.handle).toBe("amira.k");
    expect(r.marketingOptIn).toBe(false);
  });
  it("requires terms acceptance and a strong-enough password", () => {
    expect(registerSchema.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "short" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "onlyletterslong" }).success).toBe(false);
  });
});

describe("slugify", () => {
  it("creates url-safe slugs", () => {
    expect(slugify("Café Noir & Co.")).toBe("cafe-noir-and-co");
    expect(slugify("  --Hello   World--  ")).toBe("hello-world");
  });
});
