"use client";

import { ImagePlus, X } from "lucide-react";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { uploadImage } from "@/lib/upload";
import { useTr } from "@/components/i18n/provider";
import { Tr } from "@/components/i18n/tr";

export interface Evidence { id: string; url: string }

/** Up to `max` image uploads, shown as removable thumbnails. Uploads are private to the case's parties. */
export function EvidencePicker({ value, onChange, max = 5, tone = "dark", businessId }: { value: Evidence[]; onChange: (v: Evidence[]) => void; max?: number; tone?: "dark" | "light"; businessId?: string }) {
  const tr = useTr();
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const added: Evidence[] = [];
    for (const f of [...files].slice(0, max - value.length)) {
      try {
        const a = await uploadImage(f, businessId);
        added.push({ id: a.id, url: URL.createObjectURL(f) });
      } catch (e) {
        toast("error", e instanceof Error ? e.message : "Upload failed");
      }
    }
    onChange([...value, ...added]);
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="flex flex-wrap gap-2">
      {value.map((e) => (
        <span key={e.id} className="relative size-16 overflow-hidden rounded-xl ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={e.url} alt={tr("Attached image")} className="size-full object-cover" />
          <button type="button" onClick={() => onChange(value.filter((x) => x.id !== e.id))} aria-label={tr("Remove image")}
            className="absolute end-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/70 text-white"><X className="size-3" aria-hidden /></button>
        </span>
      ))}
      {value.length < max && (
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className={tone === "dark" ? "grid size-16 place-items-center rounded-xl text-ink-300 ring-1 ring-white/15 ring-dashed hover:text-white" : "grid size-16 place-items-center rounded-xl text-ink-500 ring-1 ring-ink-200 hover:text-ink-900"}>
          <ImagePlus className="size-5" aria-hidden /><span className="sr-only"><Tr>{busy ? "Uploading…" : "Add image"}</Tr></span>
        </button>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => pick(e.target.files)} />
    </div>
  );
}
