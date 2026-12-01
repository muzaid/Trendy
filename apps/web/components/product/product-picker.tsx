"use client";

import clsx from "clsx";
import { Check, Package } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";
import { priceLabel } from "./product-card";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/** Pick up to 5 live products from a business catalog to tag in a video. */
export function ProductPicker({ businessId, value, onChange, tone = "dark" }: { businessId: string; value: string[]; onChange: (ids: string[]) => void; tone?: "dark" | "light" }) {
  const tr = useTr();
  const [items, setItems] = useState<ProductDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setItems(null);
    api<{ data: ProductDto[] }>(`/businesses/${businessId}/catalog?status=active`)
      .then((r) => alive && setItems(r.data.filter((p) => p.policyStatus === "approved")))
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "Couldn't load products"));
    return () => { alive = false; };
  }, [businessId]);

  const dark = tone === "dark";
  if (error) return <p className="text-sm text-danger-500">{error}</p>;
  if (!items) return <div className="py-4"><Spinner className={clsx("size-5", dark ? "text-ink-400" : "text-ink-500")} label={tr("Loading products")} /></div>;
  if (!items.length) {
    return (
      <p className={clsx("text-sm", dark ? "text-ink-400" : "text-ink-500")}><Tr>{"No live products yet."}</Tr>{" "}<Link href={`/studio/${businessId}/products/new`} className="font-semibold underline"><Tr>{"Add one in Studio"}</Tr></Link>{" "}<Tr>{"to make videos shoppable."}</Tr></p>
    );
  }
  return (
    <div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((p) => {
          const on = value.includes(p.id);
          const full = !on && value.length >= 5;
          return (
            <li key={p.id}>
              <button
                type="button" aria-pressed={on} disabled={full}
                onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}
                className={clsx(
                  "flex w-full items-center gap-3 rounded-xl p-2 text-start ring-1 transition disabled:opacity-40",
                  dark ? (on ? "bg-volt-400/10 ring-volt-400" : "ring-white/10 hover:ring-white/25") : on ? "bg-ink-50 ring-ink-900" : "ring-ink-200 hover:ring-ink-400",
                )}
              >
                <span className="size-11 shrink-0 overflow-hidden rounded-lg bg-ink-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.images[0] ? <img src={p.images[0].url} alt="" className="size-full object-cover" /> : <Package className="m-3 size-5 text-ink-400" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={clsx("block truncate text-sm font-semibold", dark ? "text-white" : "text-ink-900")}><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></span>
                  <span className={clsx("block text-xs", dark ? "text-ink-400" : "text-ink-500")}>{priceLabel(p)}</span>
                </span>
                {on && <Check className={clsx("size-4 shrink-0", dark ? "text-volt-400" : "text-ink-900")} aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className={clsx("mt-2 text-xs", dark ? "text-ink-500" : "text-ink-500")}>{value.length}<Tr>{"/5 tagged"}</Tr></p>
    </div>
  );
}
