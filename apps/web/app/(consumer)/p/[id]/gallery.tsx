"use client";

import clsx from "clsx";
import { Package } from "lucide-react";
import { useState } from "react";
import { useTr } from "@/components/i18n/provider";

export function Gallery({ images, title }: { images: { assetId: string; url: string }[]; title: string }) {
  const tr = useTr();
  const [i, setI] = useState(0);
  if (!images.length) {
    return <div className="grid aspect-square place-items-center rounded-3xl bg-white/[0.03] ring-1 ring-white/10"><Package className="size-12 text-ink-500" aria-hidden /></div>;
  }
  return (
    <div>
      <div className="aspect-square overflow-hidden rounded-3xl bg-ink-800 ring-1 ring-white/10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={images[i]!.url} alt={`${title} — image ${i + 1} of ${images.length}`} className="size-full object-cover" />
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto" role="tablist" aria-label={tr("Product images")}>
          {images.map((img, j) => (
            <button key={img.assetId} role="tab" aria-selected={i === j} onClick={() => setI(j)} aria-label={`Show image ${j + 1}`}
              className={clsx("size-16 shrink-0 overflow-hidden rounded-xl ring-2", i === j ? "ring-volt-400" : "ring-transparent opacity-70 hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
