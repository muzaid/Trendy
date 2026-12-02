"use client";

import { createBusinessSchema, slugify } from "@vybe/domain";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, Check, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category, Country } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useCountryName } from "@/components/i18n/provider";

const STEPS = ["Basics", "Presence", "Review"] as const;
const STEP_FIELDS: Record<number, string[]> = { 0: ["name", "slug", "categorySlug", "country"], 1: ["tagline", "description", "websiteUrl", "contactEmail"], 2: [] };

export function OnboardingWizard({ categories, countries, defaultCountry }: { categories: Category[]; countries: Country[]; defaultCountry: string }) {
  const tr = useTr();
  const countryLabel = useCountryName();
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [v, setV] = useState({ name: "", slug: "", categorySlug: "", country: countries.some((c) => c.code === defaultCountry) ? defaultCountry : "", tagline: "", description: "", websiteUrl: "", contactEmail: "" });
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof v, val: string) => setV((s) => ({ ...s, [k]: val, ...(k === "name" && !slugTouched ? { slug: slugify(val) } : {}) }));

  const payload = () => {
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) if (val.trim()) out[k] = val.trim();
    return out;
  };

  function validate(upTo: number) {
    const parsed = createBusinessSchema.safeParse(payload());
    const errs: Record<string, string> = {};
    if (!parsed.success) {
      const fields = Object.entries(STEP_FIELDS).filter(([s]) => Number(s) <= upTo).flatMap(([, f]) => f);
      for (const i of parsed.error.issues) {
        const k = String(i.path[0]);
        if (fields.includes(k)) errs[k] ??= i.message;
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0 ? (parsed.success ? parsed.data : null) : null;
  }

  async function submit() {
    const data = validate(2);
    if (!data) { setStep(0); return; }
    setSaving(true);
    setFormError(null);
    try {
      const { business } = await api<{ business: { id: string; name: string } }>("/businesses", { method: "POST", body: data });
      toast("success", `${business.name} is live in your Studio`);
      router.replace(`/studio/${business.id}`);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors();
        setErrors(fe);
        if (Object.keys(fe).some((k) => STEP_FIELDS[0]!.includes(k))) setStep(0);
        setFormError(e.message);
      } else setFormError("Could not create the business");
      setSaving(false);
    }
  }

  const category = categories.find((c) => c.slug === v.categorySlug);
  const country = countries.find((c) => c.code === v.country);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div>
        <p className="text-sm font-semibold text-ink-500"><Tr>{"Business onboarding"}</Tr></p>
        <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl"><Tr>{"Set up your business on VYBE"}</Tr></h1>

        <ol className="mt-8 flex items-center gap-2" aria-label={tr("Progress")}>
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-1 items-center gap-2">
              <span className={clsx("grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold", i < step ? "bg-ink-900 text-volt-400" : i === step ? "bg-volt-400 text-ink-950" : "bg-ink-100 text-ink-400")} aria-current={i === step ? "step" : undefined}>
                {i < step ? <Check className="size-4" aria-hidden /> : i + 1}
              </span>
              <span className={clsx("text-sm font-semibold", i === step ? "text-ink-900" : "text-ink-400")}>{s}</span>
              {i < STEPS.length - 1 && <span className="mx-2 h-px flex-1 bg-ink-200" aria-hidden />}
            </li>
          ))}
        </ol>

        <div className="mt-8 rounded-3xl bg-white p-6 shadow-card ring-1 ring-ink-100 sm:p-8">
          {formError && <Alert kind="danger" className="mb-6">{formError}</Alert>}

          {step === 0 && (
            <div className="space-y-5">
              <Field tone="light" label={tr("Business name")} error={errors.name}>
                {(p) => <Input tone="light" {...p} value={v.name} onChange={(e) => set("name", e.target.value)} invalid={!!errors.name} placeholder={tr("Saffron & Salt Kitchen")} autoFocus />}
              </Field>
              <Field tone="light" label={tr("Profile link")} error={errors.slug} hint={tr("Lowercase letters, numbers and hyphens. You can't change this later.")}>
                {(p) => (
                  <div className="flex items-center overflow-hidden rounded-xl ring-1 ring-ink-200 focus-within:ring-2 focus-within:ring-ink-900">
                    <span className="bg-ink-50 px-3 py-3 text-sm text-ink-500"><Tr>{"vybe.business/b/"}</Tr></span>
                    <input {...p} value={v.slug} onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase()); }} className="h-12 flex-1 bg-white px-2 text-[15px] text-ink-900 outline-none" />
                  </div>
                )}
              </Field>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field tone="light" label={tr("Category")} error={errors.categorySlug} hint={tr(category?.restricted ? "Restricted category — requires verification before promotion." : undefined)}>
                  {(p) => (
                    <Select tone="light" {...p} value={v.categorySlug} onChange={(e) => set("categorySlug", e.target.value)} invalid={!!errors.categorySlug}>
                      <option value="" disabled>{tr("Select…")}</option>
                      {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}{c.restricted ? " (restricted)" : ""}</option>)}
                    </Select>
                  )}
                </Field>
                <Field tone="light" label={tr("Country of operation")} error={errors.country}>
                  {(p) => (
                    <Select tone="light" {...p} value={v.country} onChange={(e) => set("country", e.target.value)} invalid={!!errors.country}>
                      <option value="" disabled>{tr("Select…")}</option>
                      {countries.map((c) => <option key={c.code} value={c.code}>{countryLabel(c.code)}</option>)}
                    </Select>
                  )}
                </Field>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <Field tone="light" label={tr("Tagline")} optional error={errors.tagline} hint={`${v.tagline.length}/120`}>
                {(p) => <Input tone="light" {...p} maxLength={120} value={v.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder={tr("Modern Levantine kitchen in Dubai")} />}
              </Field>
              <Field tone="light" label={tr("About your business")} optional error={errors.description}>
                {(p) => <Textarea tone="light" {...p} maxLength={2000} value={v.description} onChange={(e) => set("description", e.target.value)} placeholder={tr("What you make, who it's for, and what followers can expect.")} />}
              </Field>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field tone="light" label={tr("Website")} optional error={errors.websiteUrl}>
                  {(p) => <Input tone="light" {...p} type="url" value={v.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} invalid={!!errors.websiteUrl} placeholder="https://" />}
                </Field>
                <Field tone="light" label={tr("Customer contact email")} optional error={errors.contactEmail} hint={tr("Kept private to your team for now.")}>
                  {(p) => <Input tone="light" {...p} type="email" value={v.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} invalid={!!errors.contactEmail} />}
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <dl className="divide-y divide-ink-100 text-sm">
                {[
                  ["Name", v.name], ["Profile link", `vybe.business/b/${v.slug}`], ["Category", category ? tr(category.name) : undefined], ["Country", country ? countryLabel(country.code) : undefined],
                  ["Tagline", v.tagline || "—"], ["Website", v.websiteUrl || "—"], ["Contact email", v.contactEmail || "—"],
                ].map(([k, val]) => (
                  <div key={k} className="flex justify-between gap-6 py-3"><dt className="text-ink-500"><Tr>{k}</Tr></dt><dd className="text-end font-medium text-ink-900">{val}</dd></div>
                ))}
              </dl>
              <Alert kind="info" title={tr("You'll be the owner")}><Tr>{"Owners control billing and ownership transfer. You can invite admins, campaign managers, editors, support agents and analysts next."}</Tr></Alert>
            </div>
          )}

          <div className="mt-8 flex items-center justify-between border-t border-ink-100 pt-6">
            <Button variant="ghost" className="text-ink-600" disabled={step === 0} onClick={() => setStep((s) => s - 1)} icon={<ArrowLeft className="size-4" aria-hidden />}><Tr>{"Back"}</Tr></Button>
            {step < 2 ? (
              <Button onClick={() => validate(step) && setStep((s) => s + 1)}><Tr>{"Continue"}</Tr>{" "}<ArrowRight className="size-4" aria-hidden /></Button>
            ) : (
              <Button onClick={submit} loading={saving}><Tr>{"Create business"}</Tr></Button>
            )}
          </div>
        </div>
      </div>

      <aside className="lg:pt-24" aria-label={tr("Live preview")}>
        <p className="mb-3 text-xs font-bold tracking-[0.15em] text-ink-400 uppercase"><Tr>{"Preview"}</Tr></p>
        <div className="overflow-hidden rounded-3xl bg-ink-950 text-white shadow-pop">
          <div className="h-24 bg-[radial-gradient(90%_120%_at_10%_0%,#c8ff3c40,transparent_55%),linear-gradient(135deg,#161931,#0e1024)]" />
          <div className="-mt-8 px-5 pb-6">
            <Avatar name={v.name || "Your Business"} size={64} square className="ring-4 ring-ink-950" />
            <p className="mt-3 font-display text-xl font-bold"><Tr>{v.name || "Your business name"}</Tr></p>
            <p className="mt-0.5 text-sm text-ink-300"><Tr>{v.tagline || "Your tagline appears here"}</Tr></p>
            <p className="mt-3 text-xs text-ink-400"><Tr>{[category?.name, country?.name].filter(Boolean).join(" · ") || "Category · Country"}</Tr></p>
          </div>
        </div>
        <p className="mt-4 flex gap-2 text-[13px] leading-relaxed text-ink-500">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /><Tr>{"After setup you can request verification. VYBE staff review it manually for now (an automated KYB provider comes later). Until then your profile shows “Not verified”."}</Tr></p>
      </aside>
    </div>
  );
}
