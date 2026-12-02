"use client";

import { crmContactCreateSchema } from "@vybe/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/** Leads who aren't on VYBE yet (e.g. from an event). The business confirms it may store their details. */
export function NewLead({ businessId }: { businessId: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({ name: "", email: "", phone: "", labels: "", consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      name: v.name, stage: "lead", labels: v.labels.split(",").map((x) => x.trim()).filter(Boolean),
      ...(v.email.trim() && { email: v.email.trim() }), ...(v.phone.trim() && { phone: v.phone.trim() }), consent: v.consent || undefined,
    };
    const parsed = crmContactCreateSchema.safeParse(body);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({});
    setSaving(true);
    try {
      const r = await api<{ contact: { id: string } }>(`/businesses/${businessId}/customers`, { method: "POST", body: parsed.data });
      toast("success", tr("Lead added"));
      router.push(`/studio/${businessId}/customers/${r.contact.id}`);
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      toast("error", err instanceof ApiError ? err.message : "Couldn't add");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="space-y-3">
      <Field tone="light" label={tr("Name")} error={errors.name}>{(p) => <Input {...p} tone="light" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
      <Field tone="light" label={tr("Email")} optional error={errors.email}>{(p) => <Input {...p} tone="light" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}</Field>
      <Field tone="light" label={tr("Phone")} optional error={errors.phone}>{(p) => <Input {...p} tone="light" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} />}</Field>
      <Field tone="light" label={tr("Labels")} optional hint={tr("Comma-separated")}>{(p) => <Input {...p} tone="light" value={v.labels} onChange={(e) => setV({ ...v, labels: e.target.value })} placeholder={tr("events, wholesale")} />}</Field>
      <Checkbox tone="light" checked={v.consent} onChange={(e) => setV({ ...v, consent: e.target.checked })} error={errors.consent}
        label={tr("This person agreed to us keeping their details to follow up with them.")} />
      <Button type="submit" loading={saving}><Tr>{"Add lead"}</Tr></Button>
    </form>
  );
}
