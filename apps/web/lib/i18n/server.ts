import "server-only";
import { localeForCountry, negotiateLocale, type FeatureFlagKey, type Locale } from "@vybe/domain";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { getMe, serverApi } from "../server";
import { asLocale, countryList, countryName, formatLocaleOf, LOCALE_COOKIE, makeT, makeTr, messagesFor } from "./index";

/** Feature flags for this visitor (one API call per request). Unreachable API → everything off. */
export const getFlags = cache(async (): Promise<Record<FeatureFlagKey, boolean>> => {
  try {
    return (await serverApi<{ flags: Record<FeatureFlagKey, boolean> }>("/flags")).flags;
  } catch {
    return {} as Record<FeatureFlagKey, boolean>;
  }
});

/**
 * The interface language for this request: the language cookie (set by the picker on this device; signed-in people's
 * choice is also saved to their account), then the account's saved language (chosen at sign-up, or the country's
 * language), then — for visitors — the main language of the country the hosting provider reports, then the browser's
 * Accept-Language. English when interface languages are switched off.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const flags = await getFlags();
  if (!flags.interface_languages) return "en";
  const jar = await cookies();
  const cookie = asLocale(jar.get(LOCALE_COOKIE)?.value);
  if (cookie) return cookie;
  const me = await getMe().catch(() => null);
  const saved = asLocale(me?.locale);
  if (saved) return saved;
  const h = await headers();
  // Country headers set by common hosts/CDNs (Vercel, Cloudflare, CloudFront). Absent in local development.
  const country = h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry") ?? h.get("cloudfront-viewer-country");
  const byCountry = localeForCountry(country);
  if (byCountry !== "en") return byCountry;
  return negotiateLocale(h.get("accept-language"));
});

/** Intl locale for dates and numbers in server components. */
export async function getFormatLocale() {
  return formatLocaleOf(await getLocale());
}

/** Server components: translate interface text by its English wording. */
export async function getTr() {
  const locale = await getLocale();
  return makeTr(messagesFor(locale), locale);
}

/** Server components: country names in the interface language. */
export async function getCountryName() {
  const locale = await getLocale();
  return Object.assign((code: string) => countryName(code, locale), { list: (codes: readonly string[]) => countryList(codes, locale) });
}

export async function getT() {
  return makeT(messagesFor(await getLocale()));
}
