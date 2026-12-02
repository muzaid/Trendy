"use client";

import { fill } from "@/lib/i18n";
import { useCountryName, useTr } from "./provider";

/** A country's name in the interface language. */
export function CountryName({ code }: { code: string }) {
  const country = useCountryName();
  return <>{country(code)}</>;
}

/** Countries in the interface language ("UAE and Pakistan"), or a count ("7 countries") when there are more than `max`. */
export function CountryList({ codes, max = Infinity }: { codes: readonly string[]; max?: number }) {
  const country = useCountryName();
  const tr = useTr();
  return <>{codes.length > max ? fill(tr("{n} countries"), { n: codes.length }) : country.list(codes)}</>;
}
