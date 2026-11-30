"use client";

import type { FeatureFlagKey, Locale } from "@vybe/domain";
import { createContext, useContext, useMemo } from "react";
import { makeT, type Messages, type TFunction } from "@/lib/i18n";

interface Ctx { locale: Locale; t: TFunction; flags: Partial<Record<FeatureFlagKey, boolean>> }
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ locale, messages, flags, children }: { locale: Locale; messages: Messages; flags: Partial<Record<FeatureFlagKey, boolean>>; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, t: makeT(messages), flags }), [locale, messages, flags]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function useCtx() {
  const c = useContext(I18nContext);
  if (!c) throw new Error("I18nProvider is missing");
  return c;
}
export const useT = () => useCtx().t;
export const useLocale = () => useCtx().locale;
/** Feature flags evaluated by the API for this visitor. Use them to hide features that are switched off. */
export const useFlag = (key: FeatureFlagKey) => !!useCtx().flags[key];
