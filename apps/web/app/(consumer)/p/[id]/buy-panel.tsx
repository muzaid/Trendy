"use client";

import { formatMoney, getCountry } from "@vybe/domain";
import clsx from "clsx";
import { ExternalLink, Truck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";

const REASON: Record<string, string> = {
  out_of_stock: "Sold out right now.",
  not_shipping_to_country: "This seller doesn't ship to your country.",
  unavailable: "This product isn't available.",
};

export function BuyPanel({ product: p, preview }: { product: ProductDto; preview: boolean }) {
  const toast = useToast();
  const firstAvailable = p.variants.find((v) => v.available) ?? p.variants[0];
  const [variantId, setVariantId] = useState(firstAvailable?.id);
  const [busy, setBusy] = useState(false);
  const v = p.variants.find((x) => x.id === variantId) ?? firstAvailable;
  const discount = v && v.compareAtMinor ? Math.round((1 - v.priceMinor / v.compareAtMinor) * 100) : 0;
  const blocked = !p.availability.available || !v?.available;

  async function buy() {
    if (!v) return;
    // Open the tab synchronously (popup blockers), then point it at the merchant URL.
    const tab = window.open("", "_blank");
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>(`/products/${p.id}/outbound`, { method: "POST", body: { variantId: v.id } });
      if (tab) { tab.opener = null; tab.location.href = url; } else window.location.href = url;
    } catch (e) {
      tab?.close();
      toast("error", e instanceof ApiError ? e.message : "Couldn't open the merchant site");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5">
      {v && (
        <p className="flex flex-wrap items-baseline gap-3">
          <span className="font-display text-3xl font-bold">{formatMoney(v.priceMinor, p.currency)}</span>
          {v.compareAtMinor && v.compareAtMinor > v.priceMinor && (
            <>
              <span className="text-lg text-ink-400 line-through"><span className="sr-only">Was </span>{formatMoney(v.compareAtMinor, p.currency)}</span>
              <span className="rounded-md bg-volt-400 px-2 py-0.5 text-sm font-bold text-ink-950">Save {discount}%</span>
            </>
          )}
        </p>
      )}

      {p.variants.length > 1 && (
        <fieldset className="mt-6">
          <legend className="mb-2 text-sm font-medium text-ink-200">Options</legend>
          <div className="flex flex-wrap gap-2">
            {p.variants.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === v?.id} onClick={() => setVariantId(x.id)}
                className={clsx("rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 transition",
                  x.id === v?.id ? "bg-white text-ink-950 ring-white" : "text-ink-100 ring-white/15 hover:ring-white/40",
                  !x.available && "line-through opacity-50")}>
                {x.title}{!x.available && <span className="sr-only"> (sold out)</span>}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-6 space-y-3">
        <Button size="lg" className="w-full" onClick={buy} loading={busy} disabled={blocked || preview} icon={<ExternalLink className="size-4" aria-hidden />}>
          {blocked ? (v && !v.available && p.availability.available ? "This option is sold out" : "Not available") : `Buy on ${p.business.name}'s site`}
        </Button>
        {!p.availability.available && p.availability.reason && <p className="text-sm text-ink-300" role="status">{REASON[p.availability.reason]}</p>}
        <p className="flex items-start gap-2 text-xs text-ink-400">
          <Truck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {p.shipsTo ? `Ships to ${p.shipsTo.map((c) => getCountry(c)?.name ?? c).join(", ")}.` : "Ships to all VYBE countries."} Checkout happens on the seller&apos;s website.
        </p>
      </div>
    </div>
  );
}
