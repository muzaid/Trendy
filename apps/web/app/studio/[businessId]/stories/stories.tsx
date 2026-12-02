"use client";

import { CircleDashed, Eye, ImagePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface StudioStory {
  id: string; caption: string; createdAt: string; expiresAt: string; views: number; status: string; live: boolean;
  media: { kind: string; url: string; posterUrl: string | null }; sticker: { kind: string; label: string } | null;
}

export function StudioStories({ businessId, slug, data, canManage, products, competitions }: {
  businessId: string; slug: string; data: { data: StudioStory[]; available: boolean }; canManage: boolean;
  products: { id: string; title: string }[]; competitions: { id: string; title: string }[];
}) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [sticker, setSticker] = useState<"none" | "product" | "competition" | "link">("none");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  async function post() {
    if (!file) return;
    setBusy(true);
    try {
      const kind = file.type.startsWith("video/") ? "video" : "image";
      const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", { method: "POST", body: { kind, mimeType: file.type, byteSize: file.size, businessId } });
      const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
      if (!res.ok) throw new ApiError(res.status, "upload", (await res.json().catch(() => null))?.error?.message ?? "Upload failed");
      const st = sticker === "product" ? { kind: "product", productId: target } : sticker === "competition" ? { kind: "competition", competitionId: target } : sticker === "link" ? { kind: "link", path: target || `/b/${slug}` } : null;
      await api(`/businesses/${businessId}/stories`, { method: "POST", body: { mediaAssetId: s.asset.id, caption, sticker: st } });
      toast("success", tr("Story posted — live for 24 hours"));
      setFile(null); setPreview(null); setCaption(""); setSticker("none"); setTarget("");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't post"); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_1fr]">
      <Panel title={tr("New story")}>
        {!data.available ? <Alert kind="warning" title={tr("Stories aren't available in your country yet")}><Tr>{"VYBE enables features per country after legal review."}</Tr></Alert> : (
          <div className="space-y-4">
            <button type="button" onClick={() => fileRef.current?.click()} className="grid aspect-[9/16] w-full max-w-[220px] place-items-center overflow-hidden rounded-2xl bg-ink-50 ring-1 ring-ink-200 hover:ring-ink-400">
              {preview ? (file?.type.startsWith("video/")
                ? <video src={preview} muted autoPlay loop playsInline className="size-full object-cover" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={preview} alt={tr("Story preview")} className="size-full object-cover" />)
                : <span className="flex flex-col items-center gap-2 text-sm text-ink-500"><ImagePlus className="size-6" aria-hidden /><Tr>{"Choose a photo or short video"}</Tr></span>}
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" className="sr-only" aria-label={tr("Story media")}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } e.target.value = ""; }} />
            <Field tone="light" label={tr("Caption")} optional>{(p) => <Input {...p} tone="light" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={150} />}</Field>
            <Field tone="light" label={tr("Sticker")} optional>
              {(p) => (
                <Select {...p} tone="light" value={sticker} onChange={(e) => { setSticker(e.target.value as typeof sticker); setTarget(""); }}>
                  <option value="none">{tr("No sticker")}</option>
                  <option value="product" disabled={!products.length}>{tr("Product")}</option>
                  <option value="competition" disabled={!competitions.length}>{tr("Competition")}</option>
                  <option value="link">{tr("Link to a VYBE page")}</option>
                </Select>
              )}
            </Field>
            {sticker === "product" && <Select tone="light" aria-label={tr("Product")} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">{tr("Choose a product")}</option>{products.map((p) => <option key={p.id} value={p.id}><Tr>{String(p.title ?? "")}</Tr></option>)}</Select>}
            {sticker === "competition" && <Select tone="light" aria-label={tr("Competition")} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">{tr("Choose a competition")}</option>{competitions.map((c) => <option key={c.id} value={c.id}><Tr>{String(c.title ?? "")}</Tr></option>)}</Select>}
            {sticker === "link" && <Input tone="light" aria-label={tr("Link")} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={`/b/${slug}`} />}
            <Button className="w-full" loading={busy} disabled={!file || ((sticker === "product" || sticker === "competition") && !target)} onClick={post}><Tr>{"Post story"}</Tr></Button>
          </div>
        )}
      </Panel>
      <Panel title={tr("Your stories (last 7 days)")}>
        {data.data.length === 0 ? <EmptyState icon={<CircleDashed className="size-6" aria-hidden />} title={tr("No stories yet")}><Tr>{"Stories appear at the top of Discover and on your profile."}</Tr></EmptyState> : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {data.data.map((s) => (
              <li key={s.id} className="overflow-hidden rounded-2xl ring-1 ring-ink-100">
                <div className="relative aspect-[9/16] bg-ink-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.media.kind === "video" ? (s.media.posterUrl ?? s.media.url) : s.media.url} alt="" className="size-full object-cover" />
                  <span className="absolute top-2 start-2">{s.status === "removed" ? <Badge tone="danger"><Tr>{"Removed"}</Tr></Badge> : s.live ? <Badge tone="success"><Tr>{"Live"}</Tr></Badge> : <Badge><Tr>{"Expired"}</Tr></Badge>}</span>
                </div>
                <div className="space-y-1 p-2.5 text-xs">
                  {s.caption && <p className="line-clamp-2 text-ink-800">{s.caption}</p>}
                  {s.sticker && <p className="text-ink-500"><Tr>{"Sticker:"}</Tr>{" "}{s.sticker.label}</p>}
                  <p className="flex items-center justify-between text-ink-500"><span className="inline-flex items-center gap-1"><Eye className="size-3.5" aria-hidden />{s.views}</span><LocalTime iso={s.createdAt} style="relative" /></p>
                  {canManage && s.live && <Button size="sm" variant="ghost" className="w-full text-danger-500" icon={<Trash2 className="size-3.5" aria-hidden />} onClick={async () => { await api(`/stories/${s.id}`, { method: "DELETE" }); router.refresh(); }}><Tr>{"Delete"}</Tr></Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
