"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BookingPicker } from "@/components/bookings/booking-picker";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { BookingActionName, BookingDto } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function CustomerActions({ booking: b, actions }: { booking: BookingDto; actions: BookingActionName[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [mode, setMode] = useState<null | "cancel" | "reschedule">(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const late = new Date(b.startAt).getTime() - Date.now() < b.cancelHours * 3_600_000;

  async function cancel() {
    setBusy(true);
    try { await api(`/bookings/${b.id}/cancel`, { method: "POST", body: { reason } }); toast("success", tr("Booking cancelled")); setMode(null); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't cancel"); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-6 space-y-4 rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
      {mode === null && (
        <div className="flex flex-wrap gap-2">
          {actions.includes("reschedule") && <Button variant="secondary" onClick={() => setMode("reschedule")}><Tr>{"Change time"}</Tr></Button>}
          {actions.includes("cancel") && <Button variant="ghost" onClick={() => setMode("cancel")}><Tr>{"Cancel booking"}</Tr></Button>}
          {!actions.includes("reschedule") && actions.includes("cancel") && <p className="w-full text-xs text-ink-400"><Tr>{"Changes are possible up to"}</Tr>{" "}{b.cancelHours}{" "}<Tr>{"hours before. To move it now, message the business."}</Tr></p>}
        </div>
      )}
      {mode === "reschedule" && (
        <>
          <BookingPicker productId={b.productId} rescheduleId={b.id} onDone={() => setMode(null)} />
          <Button variant="ghost" onClick={() => setMode(null)}><Tr>{"Keep the current time"}</Tr></Button>
        </>
      )}
      {mode === "cancel" && (
        <div className="space-y-3">
          {late && <p className="text-sm text-gold-300"><Tr>{"This is within"}</Tr>{" "}{b.cancelHours}{" "}<Tr>{"hours of your appointment, so it's recorded as a late cancellation. VYBE doesn't charge any fee."}</Tr></p>}
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} aria-label={tr("Reason (shared with the business)")} placeholder={tr("Reason (shared with the business)")}
            className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
          <div className="flex gap-2">
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={cancel}><Tr>{"Cancel booking"}</Tr></Button>
            <Button variant="ghost" onClick={() => setMode(null)}><Tr>{"Back"}</Tr></Button>
          </div>
        </div>
      )}
    </div>
  );
}
