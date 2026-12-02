"use client";

import type { FeatureFlagKey, Locale } from "@vybe/domain";
import { createContext, useContext, useMemo } from "react";
import { countryList, countryName, formatLocaleOf, makeT, makeTr, type Messages, type TFunction, type TrFunction } from "@/lib/i18n";

interface Ctx { locale: Locale; t: TFunction; tr: TrFunction; flags: Partial<Record<FeatureFlagKey, boolean>> }
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ locale, messages, flags, children }: { locale: Locale; messages: Messages; flags: Partial<Record<FeatureFlagKey, boolean>>; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, t: makeT(messages), tr: makeTr(messages, locale), flags }), [locale, messages, flags]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function useCtx() {
  const c = useContext(I18nContext);
  if (!c) throw new Error("I18nProvider is missing");
  return c;
}
export const useT = () => useCtx().t;
export const useLocale = () => useCtx().locale;
/** Translate interface text by its English wording (see <Tr>). */
export const useTr = () => useCtx().tr;
/** Intl locale for dates and numbers in client components. */
export const useFormatLocale = () => formatLocaleOf(useCtx().locale);
/** Country names in the interface language: const country = useCountryName(); country("AE"), country.list(["AE", "PK"]). */
export function useCountryName() {
  const locale = useCtx().locale;
  return useMemo(() => Object.assign((code: string) => countryName(code, locale), { list: (codes: readonly string[]) => countryList(codes, locale) }), [locale]);
}
/** Feature flags evaluated by the API for this visitor. Use them to hide features that are switched off. */
export const useFlag = (key: FeatureFlagKey) => !!useCtx().flags[key];
