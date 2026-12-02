"use client";

import { FULFILLMENT_OPTION_LABELS, formatMoney, getCountry, SERVICE_LOCATION_LABELS } from "@vybe/domain";
import clsx from "clsx";
import { CalendarClock, ExternalLink, MapPin, MessageCircle, Store, Truck } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { BookingPicker } from "@/components/bookings/booking-picker";
import { affiliateFor } from "@/components/product/affiliate-notice";
import { adClickFor } from "@/lib/ad-click";
import { useFlag } from "@/components/i18n/provider";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { fill } from "@/lib/i18n";
import { useCountryName } from "@/components/i18n/provider";

const REASON: Record<string, string> = {
  out_of_stock: "Sold out right now.",
  not_shipping_to_country: "This seller doesn't ship to your country.",
  unavailable: "This product isn't available.",
};

export function BuyPanel({ product: p, preview }: { product: ProductDto; preview: boolean }) {
  if (p.kind === "service") return <ServicePanel product={p} preview={preview} />;
  return <ProductPanel product={p} preview={preview} />;
}

function minutes(m: number) {
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ""}` : `${r} min`;
}

/** Services have no checkout: people message the business to arrange a time (online booking arrives in X2). */
function ServicePanel({ product: p, preview }: { product: ProductDto; preview: boolean }) {
  const tr = useTr();
  const toast = useToast();
  const bookingsOn = useFlag("bookings");
  const router = useRouter();
  const path = usePathname();
  const [variantId, setVariantId] = useState(p.variants[0]?.id);
  const v = p.variants.find((x) => x.id === variantId) ?? p.variants[0];
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  function compose() {
    setBody(`Hi, I'd like to book "${p.title}"${v && p.variants.length > 1 ? ` (${v.title})` : ""}. Which dates and times are available?`);
    setOpen(true);
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const r = await api<{ conversationId: string; held: boolean }>(`/businesses/${p.business.id}/conversations`, { method: "POST", body: { body, subject: `Booking: ${p.title}`.slice(0, 120) } });
      if (r.held) toast("success", tr("Sent — it will be delivered after a quick review."));
      router.push(`/inbox/${r.conversationId}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { router.push(`/login?next=${encodeURIComponent(path)}`); return; }
      toast("error", err instanceof ApiError ? err.message : "Couldn't send");
      setSending(false);
    }
  }

  return (
    <div className="mt-5">
      {v && <p className="font-display text-3xl font-bold">{formatMoney(v.priceMinor, p.currency)}</p>}
      <ul className="mt-4 flex flex-wrap gap-2 text-sm text-ink-200">
        {p.durationMinutes && <li className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 ring-1 ring-white/10"><CalendarClock className="size-4 text-volt-400" aria-hidden />{minutes(p.durationMinutes)}</li>}
        {p.serviceLocation && <li className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 ring-1 ring-white/10"><MapPin className="size-4 text-volt-400" aria-hidden /><Tr>{String(SERVICE_LOCATION_LABELS[p.serviceLocation] ?? "")}</Tr></li>}
      </ul>
      {p.variants.length > 1 && (
        <fieldset className="mt-6">
          <legend className="mb-2 text-sm font-medium text-ink-200"><Tr>{"Options"}</Tr></legend>
          <div className="flex flex-wrap gap-2">
            {p.variants.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === v?.id} onClick={() => setVariantId(x.id)}
                className={clsx("rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 transition", x.id === v?.id ? "bg-white text-ink-950 ring-white" : "text-ink-100 ring-white/15 hover:ring-white/40")}>
                <bdi><Tr>{String(x.title ?? "")}</Tr></bdi> · {formatMoney(x.priceMinor, p.currency)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {p.booking?.bookable && bookingsOn && !preview ? (
        <div className="mt-6 space-y-4">
          <h2 className="font-display text-lg font-semibold"><Tr>{"Book a time"}</Tr></h2>
          <BookingPicker productId={p.id} variantId={v?.id} />
          <button type="button" onClick={compose} className="text-sm text-ink-300 underline hover:text-white"><Tr>{"Questions first? Message"}</Tr>{" "}<bdi>{p.business.name}</bdi></button>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          <Button size="lg" className="w-full" onClick={compose} disabled={preview || !p.availability.available} icon={<MessageCircle className="size-4" aria-hidden />}><Tr>{"Message"}</Tr>{" "}<bdi>{p.business.name}</bdi>{" "}<Tr>{"to book"}</Tr></Button>
          <p className="text-xs text-ink-400"><Tr>{"This business doesn't take online bookings for this service. They'll reply in your VYBE inbox to arrange a time and payment."}</Tr></p>
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={`Book with ${p.business.name}`}>
        <form onSubmit={send} className="space-y-4 p-5">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={2000} required aria-label={tr("Message")}
            className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button type="submit" loading={sending} disabled={!body.trim()}><Tr>{"Send"}</Tr></Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

function ProductPanel({ product: p, preview }: { product: ProductDto; preview: boolean }) {
  const tr = useTr();
  const country = useCountryName();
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
      const { url } = await api<{ url: string }>(`/products/${p.id}/outbound`, { method: "POST", body: { variantId: v.id, affCode: affiliateFor(p.business.id) ?? undefined, adClickId: adClickFor(p.business.id) ?? undefined } });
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
              <span className="text-lg text-ink-400 line-through"><span className="sr-only"><Tr>{"Was"}</Tr>{" "}</span>{formatMoney(v.compareAtMinor, p.currency)}</span>
              <span className="rounded-md bg-volt-400 px-2 py-0.5 text-sm font-bold text-ink-950"><Tr>{"Save"}</Tr>{" "}{discount}%</span>
            </>
          )}
        </p>
      )}

      {p.variants.length > 1 && (
        <fieldset className="mt-6">
          <legend className="mb-2 text-sm font-medium text-ink-200"><Tr>{"Options"}</Tr></legend>
          <div className="flex flex-wrap gap-2">
            {p.variants.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === v?.id} onClick={() => setVariantId(x.id)}
                className={clsx("rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 transition",
                  x.id === v?.id ? "bg-white text-ink-950 ring-white" : "text-ink-100 ring-white/15 hover:ring-white/40",
                  !x.available && "line-through opacity-50")}>
                <bdi><Tr>{String(x.title ?? "")}</Tr></bdi>{!x.available && <span className="sr-only">{" "}<Tr>{"(sold out)"}</Tr></span>}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-6 space-y-3">
        <Button size="lg" className="w-full" onClick={buy} loading={busy} disabled={blocked || preview} icon={<ExternalLink className="size-4" aria-hidden />}>
          <Tr>{blocked ? (v && !v.available && p.availability.available ? "This option is sold out" : "Not available") : `Buy on ${p.business.name}'s site`}</Tr>
        </Button>
        {!p.availability.available && p.availability.reason && <p className="text-sm text-ink-300" role="status">{REASON[p.availability.reason]}</p>}
        <p className="flex items-start gap-2 text-xs text-ink-400">
          <Truck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {p.shipsTo ? fill(tr("Ships to {countries}."), { countries: country.list(p.shipsTo) }) : tr("Ships to all VYBE countries.")}{" "}<Tr>{"Checkout happens on the seller's website."}</Tr></p>
        {p.fulfillmentOptions.length > 0 && (
          <p className="flex items-start gap-2 text-xs text-ink-400">
            <Store className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{p.fulfillmentOptions.map((o) => FULFILLMENT_OPTION_LABELS[o]).join(" · ")}{p.pickupNote && <>{" "}<Tr>{"— pickup:"}</Tr>{" "}{p.pickupNote}</>}</span>
          </p>
        )}
      </div>
    </div>
  );
}
