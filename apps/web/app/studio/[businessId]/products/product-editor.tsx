"use client";

import { createProductSchema, FULFILLMENT_OPTION_LABELS, FULFILLMENT_OPTIONS, fromMinor, MEDIA_LIMITS, SERVICE_LOCATION_LABELS, SERVICE_LOCATIONS, SUPPORTED_CURRENCIES, updateProductSchema } from "@vybe/domain";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea, controlClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category, Country, ProductDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface VariantRow { id?: string; title: string; sku: string; price: string; compareAtPrice: string; inventory: string }
const blankVariant = (): VariantRow => ({ title: "", sku: "", price: "", compareAtPrice: "", inventory: "" });

export function ProductEditor({ businessId, categories, countries, defaultCurrency, defaultCategory, product, readOnly = false }: {
  businessId: string; categories: Category[]; countries: Country[]; defaultCurrency: string; defaultCategory: string | null; product?: ProductDto; readOnly?: boolean;
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({
    title: product?.title ?? "",
    description: product?.description ?? "",
    categorySlug: product?.category?.slug ?? defaultCategory ?? "",
    currency: product?.currency ?? defaultCurrency,
    checkoutUrl: product?.checkoutUrl ?? "",
    shipsEverywhere: !product?.shipsTo,
    shipsTo: product?.shipsTo ?? [],
    deliveryEstimate: product?.deliveryEstimate ?? "",
    returnsPolicy: product?.returnsPolicy ?? "",
    kind: (product?.kind ?? "product") as "product" | "service",
    durationMinutes: product?.durationMinutes ? String(product.durationMinutes) : "",
    serviceLocation: (product?.serviceLocation ?? "") as "" | (typeof SERVICE_LOCATIONS)[number],
    fulfillmentOptions: (product?.fulfillmentOptions ?? []) as (typeof FULFILLMENT_OPTIONS)[number][],
    pickupNote: product?.pickupNote ?? "",
    tags: (product?.tags ?? []).join(", "),
  });
  const isService = v.kind === "service";
  const [images, setImages] = useState<{ assetId: string; url: string }[]>(product?.images ?? []);
  const [variants, setVariants] = useState<VariantRow[]>(
    product?.variants.map((x) => ({
      id: x.id, title: x.title, sku: x.sku ?? "", price: fromMinor(x.priceMinor, product.currency),
      compareAtPrice: x.compareAtMinor !== null ? fromMinor(x.compareAtMinor, product.currency) : "", inventory: x.inventory === null || x.inventory === undefined ? "" : String(x.inventory),
    })) ?? [blankVariant()],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }));
  const setVar = (i: number, k: keyof VariantRow, val: string) => setVariants((rows) => rows.map((r, j) => (j === i ? { ...r, [k]: val } : r)));

  async function addImages(files: FileList) {
    setUploading(true);
    try {
      for (const f of Array.from(files).slice(0, 8 - images.length)) {
        if (!(MEDIA_LIMITS.image.mimeTypes as readonly string[]).includes(f.type)) { toast("error", `${f.name}: use JPEG, PNG or WebP`); continue; }
        if (f.size > MEDIA_LIMITS.image.maxBytes) { toast("error", `${f.name} is larger than 10 MB`); continue; }
        const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", { method: "POST", body: { kind: "image", mimeType: f.type, byteSize: f.size, businessId } });
        const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": f.type }, body: f, credentials: "same-origin" });
        const body = await res.json().catch(() => null);
        if (!res.ok) { toast("error", body?.error?.message ?? `Couldn't upload ${f.name}`); continue; }
        setImages((imgs) => [...imgs, { assetId: body.asset.id, url: body.asset.fileUrl }]);
      }
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function payload(status: "draft" | "active" | "archived" | undefined) {
    return {
      title: v.title, description: v.description, categorySlug: v.categorySlug || undefined, currency: v.currency,
      checkoutUrl: v.checkoutUrl.trim() || null, shipsTo: isService || v.shipsEverywhere ? null : v.shipsTo,
      deliveryEstimate: isService ? null : v.deliveryEstimate.trim() || null, returnsPolicy: v.returnsPolicy.trim() || null,
      kind: v.kind,
      durationMinutes: isService && v.durationMinutes ? Number(v.durationMinutes) : null,
      serviceLocation: isService && v.serviceLocation ? v.serviceLocation : null,
      fulfillmentOptions: isService ? [] : v.fulfillmentOptions,
      pickupNote: !isService && v.fulfillmentOptions.includes("pickup") ? v.pickupNote.trim() || null : null,
      tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean),
      imageAssetIds: images.map((i) => i.assetId),
      variants: variants.map((r) => ({
        ...(r.id ? { id: r.id } : {}), title: r.title, sku: r.sku, price: r.price,
        compareAtPrice: r.compareAtPrice.trim() || null, inventory: r.inventory.trim() === "" ? null : Number(r.inventory),
      })),
      ...(status ? { status } : {}),
    };
  }

  async function save(status: "draft" | "active" | "archived" | undefined, label: string) {
    setFormError(null);
    const body = payload(status);
    const schema = product ? updateProductSchema : createProductSchema;
    const parsed = schema.safeParse(product ? body : { ...body, status: status ?? "draft", checkoutUrl: body.checkoutUrl ?? undefined });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[i.path.join(".")] ??= i.message;
      setErrors(errs);
      setFormError("Please fix the highlighted fields.");
      return;
    }
    if (!isService && !v.shipsEverywhere && v.shipsTo.length === 0) { setErrors({ shipsTo: "Choose at least one country, or ship everywhere" }); return; }
    setErrors({});
    setSaving(label);
    try {
      const res = await api<{ product: ProductDto }>(product ? `/products/${product.id}` : `/businesses/${businessId}/products`, { method: product ? "PATCH" : "POST", body: parsed.data });
      const p = res.product;
      toast("success", p.policyStatus === "pending_review" ? "Saved — this category needs a quick review before it appears publicly." : status === "archived" ? "Product archived" : status === "active" ? (product?.status === "active" ? "Changes saved" : "Product is live") : "Saved");
      if (!product) router.replace(`/studio/${businessId}/products/${p.id}`);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fieldErrors()); setFormError(e.message); } else setFormError("Couldn't save the product");
    } finally {
      setSaving(null);
    }
  }

  const err = (k: string) => errors[k];
  const live = product?.status === "active";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <fieldset disabled={readOnly} className="min-w-0 space-y-6">
        {formError && <Alert kind="danger">{formError}</Alert>}
        {product?.policyStatus === "pending_review" && <Alert kind="warning" title={tr("In policy review")}><Tr>{product.policyReason ?? "This product is being reviewed."}</Tr>{" "}<Tr>{"It won't appear publicly until approved."}</Tr></Alert>}
        {readOnly && <Alert kind="info"><Tr>{"You can view this product, but your role can't edit the catalog."}</Tr></Alert>}

        <Panel title={tr("Details")}>
          <div className="space-y-5">
            <fieldset>
              <legend className="text-sm font-medium text-ink-800"><Tr>{"Type"}</Tr></legend>
              <div className="mt-2 flex gap-2">
                {(["product", "service"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={v.kind === k} onClick={() => set("kind", k)}
                    className={clsx("rounded-full px-4 py-2 text-sm font-semibold ring-1", v.kind === k ? "bg-ink-900 text-white ring-ink-900" : "text-ink-700 ring-ink-200 hover:bg-ink-50")}>
                    <Tr>{k === "product" ? "Product" : "Service"}</Tr>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[13px] text-ink-500"><Tr>{isService ? "Something you do for customers, like a class, appointment or consultation. Customers message you to book." : "Something customers buy and receive, sold on your website."}</Tr></p>
            </fieldset>
            <Field tone="light" label={tr("Title")} error={err("title")}>{(p) => <Input tone="light" {...p} value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={120} invalid={!!err("title")} placeholder={tr("Trail Shell 3L Jacket")} />}</Field>
            <Field tone="light" label={tr("Description")} optional error={err("description")} hint={`${v.description.length}/5000`}>{(p) => <Textarea tone="light" {...p} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={5000} className="min-h-32" />}</Field>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field tone="light" label={tr("Category")} hint={tr(categories.find((c) => c.slug === v.categorySlug)?.restricted ? "Restricted category — products are reviewed before going live." : undefined)}>
                {(p) => (
                  <Select tone="light" {...p} value={v.categorySlug} onChange={(e) => set("categorySlug", e.target.value)}>
                    {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}{c.restricted ? " (restricted)" : ""}</option>)}
                  </Select>
                )}
              </Field>
              <Field tone="light" label={tr("Currency")} error={err("currency")} hint={tr(product ? "Changing currency requires re-entering prices." : undefined)}>
                {(p) => <Select tone="light" {...p} value={v.currency} onChange={(e) => set("currency", e.target.value)}>{SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select>}
              </Field>
            </div>
            <Field tone="light" label={tr("Tags")} optional error={err("tags") ?? err("tags.0")} hint={tr("Comma-separated, up to 10 — helps people find this in search.")}>
              {(p) => <Input tone="light" {...p} value={v.tags} onChange={(e) => set("tags", e.target.value)} placeholder={tr("gift, vegan, handmade")} />}
            </Field>
          </div>
        </Panel>

        <Panel title={tr("Images")} action={<span className="text-xs text-ink-500">{images.length}<Tr>{"/8 · first image is the cover"}</Tr></span>}>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {images.map((img, i) => (
              <div key={img.assetId} className="group relative aspect-square overflow-hidden rounded-xl bg-ink-100 ring-1 ring-ink-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={`Product image ${i + 1}`} className="size-full object-cover" />
                {!readOnly && (
                  <div className="absolute inset-x-1 bottom-1 flex justify-between opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <span className="flex gap-1">
                      <button type="button" disabled={i === 0} onClick={() => setImages((a) => { const b = [...a]; [b[i - 1], b[i]] = [b[i]!, b[i - 1]!]; return b; })} className="grid size-7 place-items-center rounded-full bg-white/90 text-ink-800 disabled:opacity-40" aria-label={tr("Move image earlier")}><ArrowLeft className="size-3.5" /></button>
                      <button type="button" disabled={i === images.length - 1} onClick={() => setImages((a) => { const b = [...a]; [b[i + 1], b[i]] = [b[i]!, b[i + 1]!]; return b; })} className="grid size-7 place-items-center rounded-full bg-white/90 text-ink-800 disabled:opacity-40" aria-label={tr("Move image later")}><ArrowRight className="size-3.5" /></button>
                    </span>
                    <button type="button" onClick={() => setImages((a) => a.filter((x) => x.assetId !== img.assetId))} className="grid size-7 place-items-center rounded-full bg-white/90 text-danger-500" aria-label={tr("Remove image")}><X className="size-3.5" /></button>
                  </div>
                )}
              </div>
            ))}
            {!readOnly && images.length < 8 && (
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-ink-200 text-sm text-ink-500 hover:border-ink-400 hover:text-ink-800 disabled:opacity-60">
                <ImagePlus className="size-6" aria-hidden /><Tr>{uploading ? "Uploading…" : "Add images"}</Tr>
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" multiple accept={MEDIA_LIMITS.image.mimeTypes.join(",")} className="sr-only" aria-label={tr("Upload product images")} onChange={(e) => { if (e.target.files) void addImages(e.target.files); e.target.value = ""; }} />
          {err("imageAssetIds") && <p className="mt-2 text-[13px] font-medium text-danger-500">{err("imageAssetIds")}</p>}
        </Panel>

        <Panel title={tr("Options & pricing")} action={!readOnly && <Button size="sm" variant="outline-light" icon={<Plus className="size-4" aria-hidden />} onClick={() => setVariants((r) => [...r, blankVariant()])} disabled={variants.length >= 50}><Tr>{"Add option"}</Tr></Button>}>
          <p className="mb-4 text-sm text-ink-500"><Tr>{"Each option (size, colour, bundle…) has its own SKU, price and stock. Leave stock empty if you don't track it. A “was” price shows the item as on sale."}</Tr></p>
          {err("variants") && <p className="mb-3 text-[13px] font-medium text-danger-500">{err("variants")}</p>}
          <div className="space-y-3">
            {variants.map((r, i) => (
              <div key={r.id ?? `new-${i}`} className="grid grid-cols-1 gap-3 rounded-2xl bg-ink-50 p-4 sm:grid-cols-[1.2fr_1.3fr_0.8fr_0.8fr_0.6fr_auto] sm:items-start">
                {([
                  ["title", "Option name", "e.g. Medium"],
                  ["sku", "SKU", "NW-TS3-M"],
                  ["price", `Price (${v.currency})`, "249.00"],
                  ["compareAtPrice", "Was price", "Optional"],
                  ["inventory", "Stock", "∞"],
                ] as const).map(([k, label, ph]) => (
                  <label key={k} className="block text-xs font-medium text-ink-600">
                    {label}
                    <input
                      value={r[k]} placeholder={ph} inputMode={k === "price" || k === "compareAtPrice" ? "decimal" : k === "inventory" ? "numeric" : undefined}
                      onChange={(e) => setVar(i, k, k === "inventory" ? e.target.value.replace(/\D/g, "") : e.target.value)}
                      aria-invalid={!!err(`variants.${i}.${k}`) || undefined}
                      className={controlClass("light", !!err(`variants.${i}.${k}`), "mt-1 h-10 text-sm")}
                    />
                    {err(`variants.${i}.${k}`) && <span className="mt-1 block text-[12px] text-danger-500">{err(`variants.${i}.${k}`)}</span>}
                  </label>
                ))}
                {!readOnly && (
                  <button type="button" disabled={variants.length === 1} onClick={() => setVariants((rows) => rows.filter((_, j) => j !== i))}
                    className="mt-5 grid size-10 place-items-center rounded-full text-ink-500 hover:bg-white hover:text-danger-500 disabled:opacity-30" aria-label={`Remove option ${r.title || i + 1}`}>
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </Panel>

        {isService ? (
        <Panel title={tr("Service details")}>
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field tone="light" label={tr("Duration (minutes)")} error={err("durationMinutes")}>
                {(p) => <Input tone="light" {...p} type="number" min={5} max={1440} step={5} value={v.durationMinutes} onChange={(e) => set("durationMinutes", e.target.value)} invalid={!!err("durationMinutes")} placeholder="60" />}
              </Field>
              <Field tone="light" label={tr("Where it happens")} error={err("serviceLocation")}>
                {(p) => (
                  <Select tone="light" {...p} value={v.serviceLocation} onChange={(e) => set("serviceLocation", e.target.value as typeof v.serviceLocation)}>
                    <option value="">{tr("Choose…")}</option>
                    {SERVICE_LOCATIONS.map((l) => <option key={l} value={l}><Tr>{String(SERVICE_LOCATION_LABELS[l] ?? "")}</Tr></option>)}
                  </Select>
                )}
              </Field>
            </div>
            <Field tone="light" label={tr("Booking link")} optional error={err("checkoutUrl")} hint={tr("If you take bookings on your own website. Without one, customers message you on VYBE. Online booking on VYBE arrives in a later release.")}>
              {(p) => <Input tone="light" {...p} type="url" value={v.checkoutUrl} onChange={(e) => set("checkoutUrl", e.target.value)} invalid={!!err("checkoutUrl")} placeholder="https://yourbusiness.com/book" />}
            </Field>
            <Field tone="light" label={tr("Cancellation policy")} optional>{(p) => <Input tone="light" {...p} value={v.returnsPolicy} maxLength={1000} onChange={(e) => set("returnsPolicy", e.target.value)} placeholder={tr("Free cancellation up to 24 hours before")} />}</Field>
          </div>
        </Panel>
        ) : (
        <Panel title={tr("Checkout & delivery")}>
          <div className="space-y-5">
            <Field tone="light" label={tr("Checkout link")} error={err("checkoutUrl")} hint={tr("Where “Buy on merchant site” sends customers. Must start with https://. Required to publish.")}>
              {(p) => <Input tone="light" {...p} type="url" value={v.checkoutUrl} onChange={(e) => set("checkoutUrl", e.target.value)} invalid={!!err("checkoutUrl")} placeholder="https://yourshop.com/products/…" />}
            </Field>
            <fieldset>
              <legend className="text-sm font-medium text-ink-800"><Tr>{"Ships to"}</Tr></legend>
              <div className="mt-2 flex gap-2">
                {[true, false].map((all) => (
                  <button key={String(all)} type="button" aria-pressed={v.shipsEverywhere === all} onClick={() => set("shipsEverywhere", all)}
                    className={clsx("rounded-full px-4 py-2 text-sm font-semibold ring-1", v.shipsEverywhere === all ? "bg-ink-900 text-white ring-ink-900" : "text-ink-700 ring-ink-200 hover:bg-ink-50")}>
                    <Tr>{all ? "All VYBE countries" : "Selected countries"}</Tr>
                  </button>
                ))}
              </div>
              {!v.shipsEverywhere && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {countries.map((c) => {
                    const on = v.shipsTo.includes(c.code);
                    return (
                      <button key={c.code} type="button" aria-pressed={on} onClick={() => set("shipsTo", on ? v.shipsTo.filter((x) => x !== c.code) : [...v.shipsTo, c.code])}
                        className={clsx("rounded-full px-3 py-1.5 text-sm ring-1", on ? "bg-ink-100 font-semibold text-ink-900 ring-ink-300" : "text-ink-600 ring-ink-200 hover:bg-ink-50")}>
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              )}
              {err("shipsTo") && <p className="mt-2 text-[13px] font-medium text-danger-500">{err("shipsTo")}</p>}
            </fieldset>
            <fieldset>
              <legend className="text-sm font-medium text-ink-800"><Tr>{"How customers get it"}</Tr>{" "}<span className="font-normal text-ink-500"><Tr>{"(optional)"}</Tr></span></legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {FULFILLMENT_OPTIONS.map((o) => {
                  const on = v.fulfillmentOptions.includes(o);
                  return (
                    <button key={o} type="button" aria-pressed={on} onClick={() => set("fulfillmentOptions", on ? v.fulfillmentOptions.filter((x) => x !== o) : [...v.fulfillmentOptions, o])}
                      className={clsx("rounded-full px-3 py-1.5 text-sm ring-1", on ? "bg-ink-100 font-semibold text-ink-900 ring-ink-300" : "text-ink-600 ring-ink-200 hover:bg-ink-50")}>
                      <Tr>{String(FULFILLMENT_OPTION_LABELS[o] ?? "")}</Tr>
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {v.fulfillmentOptions.includes("pickup") && (
              <Field tone="light" label={tr("Pickup details")} error={err("pickupNote")} hint={tr("Where and when customers can collect.")}>
                {(p) => <Input tone="light" {...p} value={v.pickupNote} maxLength={200} onChange={(e) => set("pickupNote", e.target.value)} invalid={!!err("pickupNote")} placeholder={tr("Our shop at 12 Market St, 10:00–18:00")} />}
              </Field>
            )}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field tone="light" label={tr("Delivery estimate")} optional>{(p) => <Input tone="light" {...p} value={v.deliveryEstimate} maxLength={80} onChange={(e) => set("deliveryEstimate", e.target.value)} placeholder={tr("3–5 business days")} />}</Field>
              <Field tone="light" label={tr("Returns policy")} optional>{(p) => <Input tone="light" {...p} value={v.returnsPolicy} maxLength={1000} onChange={(e) => set("returnsPolicy", e.target.value)} placeholder={tr("Free returns within 30 days")} />}</Field>
            </div>
          </div>
        </Panel>
        )}
      </fieldset>

      {!readOnly && (
        <aside className="space-y-3 lg:sticky lg:top-8 lg:self-start">
          <Panel>
            <p className="text-sm text-ink-500"><Tr>{"Status"}</Tr></p>
            <p className="mt-1 font-display text-lg font-semibold text-ink-950"><Tr>{!product ? "New product" : product.status === "active" ? "Live" : product.status === "archived" ? "Archived" : "Draft"}</Tr></p>
            <div className="mt-5 space-y-2">
              <Button className="w-full" loading={saving === "publish"} disabled={!!saving} onClick={() => save("active", "publish")}><Tr>{live ? "Save changes" : "Publish"}</Tr></Button>
              {!live && <Button className="w-full" variant="outline-light" loading={saving === "draft"} disabled={!!saving} onClick={() => save(product?.status === "archived" ? "draft" : "draft", "draft")}><Tr>{product?.status === "archived" ? "Restore as draft" : "Save draft"}</Tr></Button>}
              {live && <Button className="w-full" variant="outline-light" loading={saving === "unpublish"} disabled={!!saving} onClick={() => save("draft", "unpublish")}><Tr>{"Unpublish"}</Tr></Button>}
              {product && product.status !== "archived" && (
                <Button className="w-full text-ink-600" variant="ghost" loading={saving === "archive"} disabled={!!saving} onClick={() => save("archived", "archive")}><Tr>{"Archive"}</Tr></Button>
              )}
            </div>
            <p className="mt-4 text-xs leading-relaxed text-ink-500"><Tr>{"Archived products disappear from your shop and from videos they're tagged in. Purchases happen on your own checkout; VYBE never handles payment details."}</Tr></p>
          </Panel>
        </aside>
      )}
    </div>
  );
}
