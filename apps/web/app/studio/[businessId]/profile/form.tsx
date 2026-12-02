"use client";

import { updateBusinessSchema, CITIES } from "@vybe/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category, Workspace } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function BusinessProfileForm({ ws, categories }: { ws: Workspace; categories: Category[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const b = ws.business;
  const initial = {
    name: b.name, categorySlug: b.category?.slug ?? "", tagline: b.tagline ?? "", description: b.description ?? "",
    websiteUrl: b.websiteUrl ?? "", contactEmail: b.contactEmail ?? "", logoUrl: b.logoUrl ?? "", coverUrl: b.coverUrl ?? "",
    city: b.city ?? "",
  };
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Send only changed fields; empty optional fields become null (cleared).
    const body: Record<string, string | null> = {};
    for (const k of Object.keys(v) as (keyof typeof v)[]) {
      if (v[k] === initial[k]) continue;
      const val = v[k].trim();
      body[k] = val === "" && k !== "name" && k !== "categorySlug" ? null : val;
    }
    const parsed = updateBusinessSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await api(`/businesses/${b.id}`, { method: "PATCH", body: parsed.data });
      toast("success", tr("Business profile saved"));
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      toast("error", err instanceof ApiError ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Panel title={tr("Identity")}>
          <div className="space-y-5">
            <Field tone="light" label={tr("Business name")} error={errors.name}>{(p) => <Input tone="light" {...p} value={v.name} onChange={set("name")} invalid={!!errors.name} />}</Field>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field tone="light" label={tr("Category")} error={errors.categorySlug}>
                {(p) => (
                  <Select tone="light" {...p} value={v.categorySlug} onChange={set("categorySlug")}>
                    {categories.map((c) => <option key={c.slug} value={c.slug}>{tr(c.name)}</option>)}
                  </Select>
                )}
              </Field>
              <Field tone="light" label={tr("Profile link")} hint={tr("Profile links are permanent.")}>{(p) => <Input tone="light" {...p} value={`vybe.business/b/${b.slug}`} disabled readOnly />}</Field>
            </div>
            <Field tone="light" label={tr("Tagline")} optional error={errors.tagline} hint={`${v.tagline.length}/120`}>{(p) => <Input tone="light" {...p} maxLength={120} value={v.tagline} onChange={set("tagline")} />}</Field>
            <Field tone="light" label={tr("About")} optional error={errors.description} hint={`${v.description.length}/2000`}>{(p) => <Textarea tone="light" {...p} maxLength={2000} value={v.description} onChange={set("description")} className="min-h-40" />}</Field>
          </div>
        </Panel>
        <Panel title={tr("Contact & links")}>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field tone="light" label={tr("Website")} optional error={errors.websiteUrl}>{(p) => <Input tone="light" {...p} type="url" value={v.websiteUrl} onChange={set("websiteUrl")} invalid={!!errors.websiteUrl} placeholder="https://" />}</Field>
            <Field tone="light" label={tr("Customer contact email")} optional error={errors.contactEmail} hint={tr("Private to your team.")}>{(p) => <Input tone="light" {...p} type="email" value={v.contactEmail} onChange={set("contactEmail")} invalid={!!errors.contactEmail} />}</Field>
            <Field tone="light" label={tr("City")} optional error={errors.city} hint={tr("Shown on your profile and used for local discovery. Your exact address isn't needed.")}>{(p) => <Select tone="light" {...p} value={v.city} onChange={set("city")}><option value="">{tr("Not shown")}</option>{CITIES.filter((c) => c.country === b.country).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
          </div>
        </Panel>
        <Panel title={tr("Brand images")}>
          <p className="mb-5 text-sm text-ink-500"><Tr>{"Paste hosted image URLs for now — direct uploads with resizing arrive with the media service in Milestone 2."}</Tr></p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field tone="light" label={tr("Logo URL")} optional error={errors.logoUrl}>{(p) => <Input tone="light" {...p} type="url" value={v.logoUrl} onChange={set("logoUrl")} invalid={!!errors.logoUrl} placeholder="https://" />}</Field>
            <Field tone="light" label={tr("Cover image URL")} optional error={errors.coverUrl}>{(p) => <Input tone="light" {...p} type="url" value={v.coverUrl} onChange={set("coverUrl")} invalid={!!errors.coverUrl} placeholder="https://" />}</Field>
          </div>
        </Panel>
      </div>

      <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
        <div className="overflow-hidden rounded-3xl bg-ink-950 text-white shadow-pop">
          <div className="h-24 bg-[radial-gradient(90%_120%_at_10%_0%,#c8ff3c40,transparent_55%),linear-gradient(135deg,#161931,#0e1024)]" />
          <div className="-mt-8 px-5 pb-6">
            <Avatar name={v.name || b.name} src={/^https?:\/\//.test(v.logoUrl) ? v.logoUrl : null} size={64} square className="ring-4 ring-ink-950" />
            <p className="mt-3 font-display text-xl font-bold">{v.name}</p>
            <p className="mt-0.5 text-sm text-ink-300"><Tr>{v.tagline || "No tagline yet"}</Tr></p>
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={!dirty} loading={saving}><Tr>{dirty ? "Save changes" : "No changes"}</Tr></Button>
        {dirty && <Button type="button" variant="ghost" className="w-full text-ink-600" onClick={() => { setV(initial); setErrors({}); }}><Tr>{"Discard changes"}</Tr></Button>}
      </div>
    </form>
  );
}
