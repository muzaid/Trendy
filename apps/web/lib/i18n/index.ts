import { isLocale, LOCALE_INFO, type Locale } from "@vybe/domain";
import { CATALOGS, en, type MessageKey, type Messages } from "./messages";
import { PHRASES } from "./phrases";

export type { Locale, MessageKey, Messages };
export const LOCALE_COOKIE = "vybe_locale";

/** English base with the locale's strings on top, so missing keys fall back to English. */
export function messagesFor(locale: Locale): Messages {
  return { ...en, ...(CATALOGS as Partial<Record<Locale, Partial<Messages>>>)[locale], ...PHRASES[locale] } as Messages;
}

export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function makeT(messages: Messages): TFunction {
  return (key, vars) => {
    let s = messages[key] ?? en[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

export type TrFunction = <T extends string | undefined>(text: T) => T;

/** Places ("1st place", "2nd") read naturally in each language: "المركز الأول", "מקום ראשון". */
const ORDINALS: Record<string, { long: (n: number) => string; short: (n: number) => string }> = {
  ar: {
    long: (n) => (n >= 1 && n <= 10 ? `المركز ${["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"][n - 1]}` : `المركز ${n}`),
    short: (n) => (n >= 1 && n <= 10 ? ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"][n - 1]! : `#${n}`),
  },
  he: {
    long: (n) => (n >= 1 && n <= 10 ? `מקום ${["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שביעי", "שמיני", "תשיעי", "עשירי"][n - 1]}` : `מקום ${n}`),
    short: (n) => `#${n}`,
  },
};
function ordinalPattern(text: string, lang: string | undefined) {
  const o = lang ? ORDINALS[lang] : undefined;
  if (!o) return null;
  const m = /^(\d+)(?:st|nd|rd|th)( place)?$/.exec(text);
  return m ? (m[2] ? o.long(Number(m[1])) : o.short(Number(m[1]))) : null;
}
/** Translate interface text by its English wording; falls back to the English. */
export function makeTr(messages: Messages, locale?: Locale): TrFunction {
  const dict = messages as unknown as Record<string, string>;
  return (<T extends string | undefined>(text: T): T => (text === undefined ? text : ((dict[text] ?? ordinalPattern(text, locale) ?? text) as T))) as TrFunction;
}

/** The Intl locale for dates and numbers. Arabic keeps Western digits, as most Gulf apps do. */
export const formatLocaleOf = (locale: Locale) => (locale === "ar" ? "ar-u-nu-latn" : locale === "ur" ? "ur-u-nu-latn" : locale);

export const dirOf = (locale: Locale) => LOCALE_INFO[locale].dir;
export const asLocale = (v: unknown): Locale | null => (isLocale(v) ? v : null);
