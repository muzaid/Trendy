import { getCountry } from "./countries";

/** Whole years between birthDate and `on`, using calendar dates (UTC). */
export function ageOn(birthDate: Date, on: Date = new Date()): number {
  let age = on.getUTCFullYear() - birthDate.getUTCFullYear();
  const m = on.getUTCMonth() - birthDate.getUTCMonth();
  if (m < 0 || (m === 0 && on.getUTCDate() < birthDate.getUTCDate())) age--;
  return age;
}

export type AgeGateResult =
  | { allowed: true; age: number; competitionEligible: boolean }
  | { allowed: false; age: number; reason: "under_min_age" | "unsupported_country" | "invalid_birth_date" };

/** Server-authoritative account age gate. Client may call it for instant feedback only. */
export function evaluateAccountAgeGate(birthDate: Date, countryCode: string, now: Date = new Date()): AgeGateResult {
  const country = getCountry(countryCode);
  if (Number.isNaN(birthDate.getTime()) || birthDate > now) {
    return { allowed: false, age: 0, reason: "invalid_birth_date" };
  }
  const age = ageOn(birthDate, now);
  if (!country) return { allowed: false, age, reason: "unsupported_country" };
  if (age > 120) return { allowed: false, age, reason: "invalid_birth_date" };
  if (age < country.minAccountAge) return { allowed: false, age, reason: "under_min_age" };
  return { allowed: true, age, competitionEligible: age >= country.minCompetitionAge };
}
