"use client";

import clsx from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { SlotsResponse } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { useFormatLocale, useTr } from "@/components/i18n/provider";

const dayLabel = (day: string, loc = "en") => new Date(`${day}T12:00:00Z`).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Pick a day and time, then book (or, with `rescheduleId`, move an existing booking).
 * The API re-checks the slot at the moment of booking, so a slot taken in the meantime is reported, not double-booked.
 */
export function BookingPicker({ productId, variantId, rescheduleId, onDone }: { productId: string; variantId?: string; rescheduleId?: string; onDone?: () => void }) {
  const tr = useTr();
  const loc = useFormatLocale();
  const router = useRouter();
  const path = usePathname();
  const toast = useToast();
  const [from, setFrom] = useState<string | null>(null);
  const [data, setData] = useState<SlotsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useRef(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    api<SlotsResponse>(`/products/${productId}/slots?days=7${from ? `&from=${from}` : ""}`)
      .then((r) => { if (cancelled) return; setData(r); setError(null); const first = r.days.find((d) => d.slots.length); setDay((cur) => (cur && r.days.some((d) => d.day === cur) ? cur : first?.day ?? r.days[0]?.day ?? null)); })
      .catch((e) => { if (!cancelled) setError(e instanceof ApiError ? e.message : "Couldn't load times"); });
    return () => { cancelled = true; };
  }, [productId, from]);

  async function book() {
    if (!slot) return;
    setBusy(true);
    try {
      if (rescheduleId) {
        await api(`/bookings/${rescheduleId}/reschedule`, { method: "POST", body: { startAt: slot } });
        toast("success", tr("Booking moved"));
        onDone?.();
        router.refresh();
      } else {
        const r = await api<{ booking: { id: string; status: string } }>("/bookings", { method: "POST", body: { productId, variantId, startAt: slot, note: note.trim() || undefined, idempotencyKey: key.current } });
        toast("success", r.booking.status === "requested" ? "Request sent — the business will confirm" : "Booked!");
        router.push(`/me/bookings/${r.booking.id}`);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { router.push(`/login?next=${encodeURIComponent(path)}`); return; }
      toast("error", e instanceof ApiError ? e.message : "Couldn't book");
      if (e instanceof ApiError && e.status === 409) { setSlot(null); setFrom((f) => f); setData(null); api<SlotsResponse>(`/products/${productId}/slots?days=7${from ? `&from=${from}` : ""}`).then(setData).catch(() => {}); }
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-ink-300" role="alert">{error}</p>;
  if (!data) return <p className="text-sm text-ink-400" role="status"><Tr>{"Loading available times…"}</Tr></p>;
  const today = data.days[0]?.day;
  const current = data.days.find((d) => d.day === day);
  const tz = data.timeZone.replaceAll("_", " ");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" aria-label={tr("Earlier days")} disabled={!from} onClick={() => setFrom(from ? (addDays(from, -7) <= (today ?? from) ? null : addDays(from, -7)) : null)}
          className="grid size-9 shrink-0 place-items-center rounded-full ring-1 ring-white/15 disabled:opacity-30"><ChevronLeft className="size-4" aria-hidden /></button>
        <div className="flex flex-1 gap-1.5 overflow-x-auto" role="radiogroup" aria-label={tr("Day")}>
          {data.days.map((d) => (
            <button key={d.day} type="button" role="radio" aria-checked={d.day === day} disabled={!d.slots.length} onClick={() => { setDay(d.day); setSlot(null); }}
              className={clsx("min-w-16 shrink-0 rounded-xl px-2 py-2 text-xs font-semibold ring-1 transition", d.day === day ? "bg-white text-ink-950 ring-white" : "text-ink-100 ring-white/15 hover:ring-white/40", !d.slots.length && "opacity-40 line-through")}>
              {dayLabel(d.day, loc)}
            </button>
          ))}
        </div>
        <button type="button" aria-label={tr("Later days")} onClick={() => setFrom(addDays(data.days.at(-1)?.day ?? today ?? "", 1))}
          className="grid size-9 shrink-0 place-items-center rounded-full ring-1 ring-white/15"><ChevronRight className="size-4" aria-hidden /></button>
      </div>
      {current && current.slots.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`${tr("Times on")} ${dayLabel(current.day, loc)} (${tz})`}>
          {current.slots.map((s) => (
            <button key={s.start} type="button" role="radio" aria-checked={slot === s.start} onClick={() => setSlot(s.start)}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1", slot === s.start ? "bg-volt-400 text-ink-950 ring-volt-400" : "text-ink-100 ring-white/15 hover:ring-white/40")}><Tr>{String(s.label ?? "")}</Tr></button>
          ))}
        </div>
      ) : <p className="text-sm text-ink-300"><Tr>{"No free times this day. Try another day."}</Tr></p>}
      <p className="text-xs text-ink-400"><Tr>{"Times are in"}</Tr>{" "}{tz}{" "}<Tr>{"(the business's time zone). Free changes up to"}</Tr>{" "}{data.settings.cancelHours}{" "}<Tr>{"hours before."}</Tr>{" "}<Tr>{data.settings.autoConfirm ? "Bookings are confirmed straight away." : "The business confirms each booking."}</Tr>{" "}<Tr>{"You pay at the business."}</Tr></p>
      {!rescheduleId && (
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} aria-label={tr("Note for the business (optional)")} placeholder={tr("Note for the business (optional)")}
          className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
      )}
      <Button size="lg" className="w-full" disabled={!slot} loading={busy} onClick={book}><Tr>{rescheduleId ? "Move to this time" : slot ? `Book ${current?.slots.find((s) => s.start === slot)?.label ?? ""}` : "Choose a time"}</Tr></Button>
    </div>
  );
}
