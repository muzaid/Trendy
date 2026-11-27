/**
 * Launch-market seed configuration. These values are PLACEHOLDERS for development and
 * MUST be confirmed by legal review per market before launch (see docs/security-and-compliance.md).
 */
export interface CountryConfig {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  currency: string; // ISO 4217
  /** Minimum age to create an account. */
  minAccountAge: number;
  /** Minimum age for marketing communications / competitions without guardian flow. */
  minCompetitionAge: number;
  /** Random-draw (chance-based) competitions allowed by default? */
  randomDrawAllowed: boolean;
  regionLabel: string;
}

export const COUNTRIES: readonly CountryConfig[] = [
  { code: "US", name: "United States", currency: "USD", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "State" },
  { code: "GB", name: "United Kingdom", currency: "GBP", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "Region" },
  { code: "DE", name: "Germany", currency: "EUR", minAccountAge: 16, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "State" },
  { code: "AE", name: "United Arab Emirates", currency: "AED", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "Emirate" },
  { code: "PK", name: "Pakistan", currency: "PKR", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "Province" },
  { code: "IN", name: "India", currency: "INR", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "State" },
  { code: "BR", name: "Brazil", currency: "BRL", minAccountAge: 13, minCompetitionAge: 18, randomDrawAllowed: false, regionLabel: "State" },
] as const;

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as [string, ...string[]];

export function getCountry(code: string): CountryConfig | undefined {
  return COUNTRIES.find((c) => c.code === code.toUpperCase());
}
