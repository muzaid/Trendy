"use client";

import { openSupportCaseSchema, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_INFO, type SupportCategory, type SupportLinkType } from "@vybe/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/i18n/provider";
import { EvidencePicker, type Evidence } from "@/components/support/evidence-picker";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Alert } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";

export interface Linkable { type: SupportLinkType; id: string; label: string }

/**
 * Guided case form. The category decides who handles it and what it can be linked to; the API re-checks all of it.
 * Products, ads and videos are linked from their own pages ("Report a problem"), which pass `preset`.
 */
export function NewCaseForm({ linkable, preset }: { linkable: { prizes: Linkable[]; competitions: Linkable[] }; preset: { category?: SupportCategory; link?: Linkable } }) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [category, setCategory] = useState<SupportCategory | "">(preset.category ?? "");
  const [linkId, setLinkId] = useState(preset.link?.id ?? "");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const info = category ? SUPPORT_CATEGORY_INFO[category] : null;
  const options: Linkable[] =
    category === "prize" ? linkable.prizes
      : category === "competition" ? linkable.competitions
        : preset.link && info?.links.includes(preset.link.type) ? [preset.link] : [];
  const linkRequired = info?.responsibility === "business";
  const chosen = options.find((o) => o.id === linkId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = { category, subject, description, evidenceAssetIds: evidence.map((x) => x.id), ...(chosen && { link: { type: chosen.type, id: chosen.id } }) };
    const parsed = openSupportCaseSchema.safeParse(body);
    const errs: Record<string, string> = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
    if (linkRequired && !chosen) errs.link = "Choose what this is about";
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setErrors({});
    setSaving(true);
    try {
      const r = await api<{ case: { id: string; reference: string } }>("/support/cases", { method: "POST", body: parsed.data });
      toast("success", `${t("support.submitted")}: ${r.case.reference}`);
      router.push(`/support/${r.case.id}`);
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      toast("error", err instanceof ApiError ? err.message : t("common.error"));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label={t("support.category")} error={errors.category}>
        {(p) => (
          <Select {...p} value={category} onChange={(e) => { setCategory(e.target.value as SupportCategory); setLinkId(""); }}>
            <option value="" disabled>{t("support.aboutNone")}</option>
            {SUPPORT_CATEGORIES.map((c) => <option key={c} value={c}>{SUPPORT_CATEGORY_INFO[c].label}</option>)}
          </Select>
        )}
      </Field>
      {info && <p className="-mt-3 text-sm text-ink-300">{info.help}</p>}
      {category === "safety" && <Alert kind="warning">{t("support.safetyNote")}</Alert>}

      {info && info.links.length > 0 && (
        options.length ? (
          <Field label={t("support.about")} error={errors.link} optional={!linkRequired}>
            {(p) => (
              <Select {...p} value={linkId} onChange={(e) => setLinkId(e.target.value)}>
                <option value="">{t("support.aboutNone")}</option>
                {options.map((o) => <option key={o.id} value={o.id}><Tr>{String(o.label ?? "")}</Tr></option>)}
              </Select>
            )}
          </Field>
        ) : linkRequired ? (
          <Alert kind="info">
            <Tr>{category === "prize" ? "You don't have any prizes yet."
              : category === "competition" ? "You haven't entered any competitions yet."
                : "Open this from the item's page: use \"Report a problem\" on the product, so we know which business to contact."}</Tr>
          </Alert>
        ) : null
      )}

      <Field label={t("support.subject")} hint={t("support.subjectHint")} error={errors.subject}>
        {(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} />}
      </Field>
      <Field label={t("support.description")} hint={t("support.descriptionHint")} error={errors.description}>
        {(p) => <Textarea {...p} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} />}
      </Field>
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink-100">{t("support.evidence")}</p>
        <EvidencePicker value={evidence} onChange={setEvidence} />
        <p className="mt-1.5 text-[13px] text-ink-400">{t("support.evidenceHint")}</p>
      </div>
      {info && (
        <p className="text-sm text-ink-300">
          {info.responsibility === "business"
            ? `This goes to the business first. They're asked to respond within ${info.respondHours} hours; if they don't, you can escalate to VYBE.`
            : `VYBE support handles this. We aim to respond within ${info.respondHours} hours.`}
        </p>
      )}
      <Button type="submit" size="lg" loading={saving} disabled={!category || (linkRequired && options.length === 0)}>{t("support.submit")}</Button>
    </form>
  );
}
