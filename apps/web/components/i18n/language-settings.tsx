"use client";

import { LOCALE_INFO, LOCALES, type Locale } from "@vybe/domain";
import { Globe } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { LOCALE_COOKIE } from "@/lib/i18n";
import { useFlag, useLocale, useT } from "./provider";

/** Remember the language on this device (one year). Not sensitive, so it's a plain cookie. */
export function rememberLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

const zones = (): string[] => {
  try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return ["UTC"]; }
};

/** Settings section for signed-in people: saved to the account and remembered on this device. */
export function LanguageSettings({ initialTimeZone }: { initialTimeZone: string | null }) {
  const t = useT();
  const current = useLocale();
  const enabled = useFlag("interface_languages");
  const router = useRouter();
  const toast = useToast();
  const [locale, setLocale] = useState<Locale>(current);
  const [timeZone, setTimeZone] = useState(initialTimeZone ?? "");
  const [saving, setSaving] = useState(false);
  const allZones = useMemo(zones, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/me/regional", { method: "PATCH", body: { locale, timeZone: timeZone || null } });
      rememberLocale(locale);
      toast("success", t("lang.saved"));
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : t("common.error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-12 border-t border-white/10 pt-8" aria-labelledby="lang-title">
      <h2 id="lang-title" className="flex items-center gap-2 font-display text-xl font-bold"><Globe className="size-5 text-volt-400" aria-hidden />{t("lang.title")}</h2>
      <p className="mt-1 text-sm text-ink-300">{t("lang.description")}</p>
      <form onSubmit={save} className="mt-5 space-y-5">
        {enabled && (
          <Field label={t("lang.language")}>
            {(p) => (
              <Select {...p} value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
                {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_INFO[l].name}{l !== "en" ? ` — ${LOCALE_INFO[l].english}` : ""}</option>)}
              </Select>
            )}
          </Field>
        )}
        {locale !== "en" && <Alert kind="info">{t("lang.draftNote")}</Alert>}
        <Field label={t("lang.timeZone")}>
          {(p) => (
            <Select {...p} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
              <option value="">{t("lang.timeZoneAuto")}</option>
              {allZones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </Select>
          )}
        </Field>
        <Button type="submit" loading={saving}>{t("lang.save")}</Button>
      </form>
    </section>
  );
}

/** Compact picker for visitors (footer, sign-in pages). Signed-in people use Settings so it's saved to their account. */
export function LanguagePicker({ className }: { className?: string }) {
  const t = useT();
  const current = useLocale();
  const router = useRouter();
  if (!useFlag("interface_languages")) return null;
  return (
    <label className={className}>
      <span className="sr-only">{t("lang.picker")}</span>
      <span className="relative inline-flex items-center">
        <Globe className="pointer-events-none absolute start-3 size-4 text-ink-400" aria-hidden />
        <select
          value={current}
          onChange={(e) => { rememberLocale(e.target.value as Locale); router.refresh(); }}
          className="h-9 appearance-none rounded-full bg-white/5 ps-9 pe-4 text-sm text-ink-100 ring-1 ring-white/10 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-volt-400"
        >
          {LOCALES.map((l) => <option key={l} value={l} className="bg-ink-900">{LOCALE_INFO[l].name}</option>)}
        </select>
      </span>
    </label>
  );
}
