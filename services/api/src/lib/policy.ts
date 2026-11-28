import { countryPolicies, type Db } from "@vybe/db";
import { ageOn, evaluatePolicy, type PolicyFeature } from "@vybe/domain";
import { eq } from "drizzle-orm";
import { DomainError, ErrorCode } from "./errors";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

/** Policy engine: is `feature` available in `country` (and for this person's age)? Latest effective version wins. */
export async function featurePolicy(db: Tx, feature: PolicyFeature, country: string, birthDate?: string | Date | null, now = new Date()) {
  const rows = await db.select().from(countryPolicies).where(eq(countryPolicies.featureKey, feature));
  const age = birthDate ? ageOn(new Date(birthDate), now) : null;
  return evaluatePolicy(rows, country, feature, age, now);
}

export async function requireFeature(db: Tx, feature: PolicyFeature, country: string, birthDate?: string | Date | null) {
  const p = await featurePolicy(db, feature, country, birthDate);
  if (!p.allowed) {
    throw new DomainError(p.reason === "under_age" ? ErrorCode.AGE_RESTRICTED : ErrorCode.REGION_UNAVAILABLE,
      p.reason === "under_age" ? `You must be ${p.minAge}+ to use this.` : "This isn't available in your country yet.");
  }
  return p;
}
