"use client";

import { evaluateAccountAgeGate, getCountry, isLocale, registerSchema } from "@vybe/domain";
import clsx from "clsx";
import { Briefcase, Check, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import type { Category, Country } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { fill } from "@/lib/i18n";
import { useCountryName } from "@/components/i18n/provider";

const ACCOUNT_KINDS = [
  { value: "personal", icon: UserRound, title: "Personal", text: "Watch, enter competitions, vote and share." },
  { value: "business", icon: Briefcase, title: "Business", text: "Run your own competitions and see who took part." },
] as const;

export function SignupForm({ categories, countries, next, accountType = "personal" }: { categories: Category[]; countries: Country[]; next: string; accountType?: "personal" | "business" }) {
  const tr = useTr();
  const country = useCountryName();
  const router = useRouter();
  const [v, setV] = useState({
    email: "", password: "", displayName: "", handle: "", birthDate: "", country: "",
    acceptTerms: false, marketingOptIn: false, interests: [] as string[], accountType: accountType as "personal" | "business",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }));

  // Instant, client-side preview of the age gate. The server re-evaluates and is authoritative.
  const ageNotice = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.birthDate) || !v.country) return null;
    const gate = evaluateAccountAgeGate(new Date(`${v.birthDate}T00:00:00Z`), v.country);
    if (!gate.allowed && gate.reason === "under_min_age") {
      return { kind: "danger" as const, text: fill(tr("You must be at least {age} to join VYBE in {country}."), { age: getCountry(v.country)?.minAccountAge ?? 13, country: country(v.country) }) };
    }
    if (gate.allowed && !gate.competitionEligible) {
      return { kind: "info" as const, text: "You can browse and follow businesses. Competitions and marketing messages unlock at 18 in your country." };
    }
    return null;
  }, [v.birthDate, v.country]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = registerSchema.safeParse(v);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      document.getElementById(`f-${Object.keys(errs)[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      // A language picked before signing up stays with the account; otherwise the server uses the country's language.
      const cookie = document.cookie.match(/(?:^|; )vybe_locale=([^;]+)/)?.[1];
      const picked = isLocale(cookie) ? cookie : null;
      await api("/auth/register", { method: "POST", body: { ...parsed.data, ...(picked ? { locale: picked } : {}) } });
      // A new business account sets up its business first; Studio is its home.
      router.replace(parsed.data.accountType === "business" && next === "/feed" ? "/studio/new" : next);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setFormError(err.message);
      } else setFormError("Could not create your account");
      setLoading(false);
    }
  }

  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold"><Tr>{"Join VYBE"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Already have an account?"}</Tr>{" "}<Link href="/login" className="font-semibold text-volt-400 hover:underline"><Tr>{"Log in"}</Tr></Link>
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-10 space-y-8">
        {formError && <Alert kind="danger">{formError}</Alert>}

        <fieldset>
          <legend className="mb-4 text-xs font-bold tracking-[0.15em] text-ink-400 uppercase"><Tr>{"Account type"}</Tr></legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={tr("Account type")}>
            {ACCOUNT_KINDS.map((k) => {
              const on = v.accountType === k.value;
              return (
                <button key={k.value} type="button" role="radio" aria-checked={on} onClick={() => set("accountType", k.value)}
                  className={clsx("flex items-start gap-3 rounded-2xl p-4 text-start ring-1 transition-all", on ? "bg-volt-400/10 ring-2 ring-volt-400" : "bg-white/[0.03] ring-white/10 hover:ring-white/25")}>
                  <k.icon className={clsx("mt-0.5 size-5 shrink-0", on ? "text-volt-400" : "text-ink-400")} aria-hidden />
                  <span>
                    <span className="block font-semibold"><Tr><Tr>{String(k.title ?? "")}</Tr></Tr></span>
                    <span className="mt-0.5 block text-sm text-ink-300"><Tr>{k.text}</Tr></span>
                  </span>
                </button>
              );
            })}
          </div>
          {v.accountType === "business" && <p className="mt-3 text-[13px] text-ink-400"><Tr>{"Business accounts can't enter, vote in or like competition entries. You can switch later if you have no open entries."}</Tr></p>}
        </fieldset>

        <fieldset className="space-y-5">
          <legend className="mb-4 text-xs font-bold tracking-[0.15em] text-ink-400 uppercase"><Tr>{"Your account"}</Tr></legend>
          <div id="f-displayName"><Field label={tr("Name")} error={errors.displayName}>
            {(p) => <Input {...p} autoComplete="name" value={v.displayName} onChange={(e) => set("displayName", e.target.value)} invalid={!!errors.displayName} placeholder={tr("Amira Khalil")} />}
          </Field></div>
          <div id="f-handle"><Field label={tr("Handle")} error={errors.handle} hint={tr("Your public @name. Letters, numbers, dots and underscores.")}>
            {(p) => (
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 start-4 -translate-y-1/2 text-ink-400">@</span>
                <Input {...p} autoComplete="username" value={v.handle} onChange={(e) => set("handle", e.target.value.toLowerCase())} invalid={!!errors.handle} className="ps-8" placeholder="amira.k" />
              </div>
            )}
          </Field></div>
          <div id="f-email"><Field label={tr("Email")} error={errors.email}>
            {(p) => <Input {...p} type="email" autoComplete="email" value={v.email} onChange={(e) => set("email", e.target.value)} invalid={!!errors.email} placeholder={tr("you@company.com")} />}
          </Field></div>
          <div id="f-password"><Field label={tr("Password")} error={errors.password} hint={tr("At least 10 characters, including a letter and a number.")}>
            {(p) => <Input {...p} type="password" autoComplete="new-password" value={v.password} onChange={(e) => set("password", e.target.value)} invalid={!!errors.password} />}
          </Field></div>
        </fieldset>

        <fieldset className="space-y-5">
          <legend className="mb-4 text-xs font-bold tracking-[0.15em] text-ink-400 uppercase"><Tr>{"Where you are"}</Tr></legend>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div id="f-country"><Field label={tr("Country")} error={errors.country}>
              {(p) => (
                <Select {...p} value={v.country} onChange={(e) => set("country", e.target.value)} invalid={!!errors.country}>
                  <option value="" disabled>{tr("Select…")}</option>
                  {countries.map((c) => <option key={c.code} value={c.code}><bdi>{c.name}</bdi></option>)}
                </Select>
              )}
            </Field></div>
            <div id="f-birthDate"><Field label={tr("Date of birth")} error={errors.birthDate}>
              {(p) => <Input {...p} type="date" autoComplete="bday" value={v.birthDate} onChange={(e) => set("birthDate", e.target.value)} invalid={!!errors.birthDate} max={new Date().toISOString().slice(0, 10)} />}
            </Field></div>
          </div>
          {ageNotice && <Alert kind={ageNotice.kind}>{ageNotice.text}</Alert>}
          <p className="text-[13px] text-ink-400"><Tr>{"We use your country and age to apply local rules for content, competitions and messaging. Your birth date is never shown publicly."}</Tr></p>
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-xs font-bold tracking-[0.15em] text-ink-400 uppercase"><Tr>{"What you're into"}</Tr></legend>
          <p className="mb-4 text-[13px] text-ink-400"><Tr>{"Optional — pick up to 12. You can reset personalisation any time."}</Tr></p>
          <div className="flex flex-wrap gap-2">
            {categories.filter((c) => !c.restricted).map((c) => {
              const on = v.interests.includes(c.slug);
              return (
                <button
                  key={c.slug}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("interests", on ? v.interests.filter((s) => s !== c.slug) : [...v.interests, c.slug].slice(0, 12))}
                  className={clsx(
                    "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ring-1 transition-all",
                    on ? "bg-volt-400 text-ink-950 ring-volt-400" : "bg-white/[0.03] text-ink-200 ring-white/10 hover:ring-white/25",
                  )}
                >
                  {on && <Check className="size-3.5" aria-hidden />}
                  <bdi>{c.name}</bdi>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="sr-only"><Tr>{"Consents"}</Tr></legend>
          <div id="f-acceptTerms">
            <Checkbox
              checked={v.acceptTerms}
              onChange={(e) => set("acceptTerms", e.target.checked)}
              error={errors.acceptTerms}
              label={<><Tr>{"I agree to the VYBE Terms of Service and Privacy Policy"}</Tr>{" "}<span className="text-ink-400"><Tr>{"(draft documents — final versions need legal review before launch)"}</Tr></span>.</>}
            />
          </div>
          <Checkbox
            checked={v.marketingOptIn}
            onChange={(e) => set("marketingOptIn", e.target.checked)}
            label={tr("Send me announcements from businesses I follow and VYBE news. You can opt out at any time.")}
          />
        </fieldset>

        <Button type="submit" size="lg" loading={loading} className="w-full"><Tr>{"Create account"}</Tr></Button>
      </form>
    </div>
  );
}
