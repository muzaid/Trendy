import { isLocale, LOCALE_INFO, type Locale } from "@vybe/domain";
import { CATALOGS, en, type MessageKey, type Messages } from "./messages";

export type { Locale, MessageKey, Messages };
export const LOCALE_COOKIE = "vybe_locale";

/** English base with the locale's strings on top, so missing keys fall back to English. */
export function messagesFor(locale: Locale): Messages {
  return { ...en, ...CATALOGS[locale] } as Messages;
}

export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function makeT(messages: Messages): TFunction {
  return (key, vars) => {
    let s = messages[key] ?? en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

export const dirOf = (locale: Locale) => LOCALE_INFO[locale].dir;
export const asLocale = (v: unknown): Locale | null => (isLocale(v) ? v : null);
