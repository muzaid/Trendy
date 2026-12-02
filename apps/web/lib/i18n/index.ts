import { getCountry, isLocale, LOCALE_INFO, type Locale } from "@vybe/domain";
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
  ur: {
    long: (n) => `${n === 1 ? "پہلی" : n === 2 ? "دوسری" : n === 3 ? "تیسری" : `${n}ویں`} پوزیشن`,
    short: (n) => (n === 1 ? "پہلا" : n === 2 ? "دوسرا" : n === 3 ? "تیسرا" : `${n}واں`),
  },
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
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Phrases with {placeholders} ("{n}% vs prior 7 days") also translate text built with real values ("+12% vs prior 7 days"):
 * the values are carried into the translated template. Exact phrases always win.
 */
function compileTemplates(dict: Record<string, string>) {
  return Object.keys(dict).filter((k) => /\{\w+\}/.test(k)).map((k) => {
    const names: string[] = [];
    const source = k.split(/(\{\w+\})/).map((part) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (!m) return escapeRe(part);
      names.push(m[1]!);
      return "(.+?)";
    }).join("");
    return { re: new RegExp(`^${source}$`), names, out: dict[k]!, fixed: k.replace(/\{\w+\}/g, "").length };
  })
    // Most specific first: "Views up {n}%…" must win over "Views {n}%…".
    .sort((a, b) => b.fixed - a.fixed);
}

/** Translate interface text by its English wording; falls back to the English. */
export function makeTr(messages: Messages, locale?: Locale): TrFunction {
  const dict = messages as unknown as Record<string, string>;
  const templates = compileTemplates(dict);
  const byTemplate = (text: string) => {
    for (const t of templates) {
      const m = t.re.exec(text);
      if (m) return fill(t.out, Object.fromEntries(t.names.map((n, i) => [n, m[i + 1]!])));
    }
    return null;
  };
  return (<T extends string | undefined>(text: T): T => (text === undefined ? text : ((dict[text] ?? ordinalPattern(text, locale) ?? byTemplate(text) ?? text) as T))) as TrFunction;
}

/** The Intl locale for dates and numbers. Arabic keeps Western digits, as most Gulf apps do. */
export const formatLocaleOf = (locale: Locale) => (locale === "ar" ? "ar-u-nu-latn" : locale === "ur" ? "ur-u-nu-latn" : locale);

export const dirOf = (locale: Locale) => LOCALE_INFO[locale].dir;
export const asLocale = (v: unknown): Locale | null => (isLocale(v) ? v : null);

/** Fill {name} placeholders in a translated template: fill(tr("{n} countries"), { n: 4 }). */
export const fill = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

const regionNames = new Map<Locale, Intl.DisplayNames | null>();
/** A country's name in the interface language (from the platform's locale data), falling back to its English name. */
export function countryName(code: string, locale: Locale): string {
  const upper = code.toUpperCase();
  if (locale !== "en") {
    if (!regionNames.has(locale)) {
      try { regionNames.set(locale, new Intl.DisplayNames([formatLocaleOf(locale)], { type: "region" })); } catch { regionNames.set(locale, null); }
    }
    const n = regionNames.get(locale)?.of(upper);
    if (n && n !== upper) return n;
  }
  return getCountry(upper)?.name ?? upper;
}

/** A list of countries in the interface language, joined with the language's list separator. */
export function countryList(codes: readonly string[], locale: Locale): string {
  const names = codes.map((c) => countryName(c, locale));
  try { return new Intl.ListFormat(formatLocaleOf(locale), { style: "short", type: "conjunction" }).format(names); } catch { return names.join(", "); }
}
