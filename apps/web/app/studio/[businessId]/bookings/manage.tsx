"use client";

import { formatMoney } from "@vybe/domain";
import { CalendarCheck2, CalendarX2, CheckCircle2, Plus, Trash2, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { ProductDto } from "@/lib/types";
import type { BookingDto, OpeningHoursDto } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useFormatLocale } from "@/components/i18n/provider";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function useAction() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, path: string, body: object, ok: string) {
    setBusy(key);
    try { await api(path, { method: "POST", body }); toast("success", ok); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setBusy(null); }
  }
  return { busy, run };
}

export function BookingList({ bookings, timeZone, empty }: { bookings: BookingDto[]; timeZone: string; empty: string }) {
  const loc = useFormatLocale();
  if (!bookings.length) return <EmptyState icon={<CalendarCheck2 className="size-6" aria-hidden />} title={empty}><Tr>{"Times shown in"}</Tr>{" "}{timeZone.replace("_", " ")}.</EmptyState>;
  let lastDay = "";
  return (
    <ul className="divide-y divide-ink-100">
      {bookings.map((b) => {
        const header = b.localDay !== lastDay ? b.localDay : null;
        lastDay = b.localDay;
        return (
          <li key={b.id} className="py-3">
            {header && <p className="mb-2 text-xs font-bold tracking-wide text-ink-600 uppercase">{new Date(`${header}T12:00:00Z`).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</p>}
            <Row b={b} />
          </li>
        );
      })}
    </ul>
  );
}

function Row({ b }: { b: BookingDto }) {
  const tr = useTr();
  const { busy, run } = useAction();
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState<null | "decline" | "cancel">(null);
  const started = new Date(b.startAt) <= new Date();
  const active = b.status === "requested" || b.status === "confirmed";
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
      <span className="w-14 shrink-0 font-display text-lg font-semibold text-ink-950">{b.localTime}</span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink-950">{b.service} · {b.customer?.displayName} <span className="font-normal text-ink-600">@{b.customer?.handle}</span></p>
        <p className="text-ink-600">
          <span className="font-mono text-xs">{b.reference}</span> · {b.statusLabel}{b.priceMinor !== null && ` · ${formatMoney(b.priceMinor, b.currency)} (paid at the business)`}
          <Tr>{b.lateCancel && " · late cancellation"}</Tr>
        </p>
        {b.customerNote && <p className="mt-1 rounded-lg bg-ink-50 px-2.5 py-1.5 text-ink-700">“{b.customerNote}”</p>}
        {b.cancelReason && <p className="mt-1 text-ink-600"><Tr>{"Reason:"}</Tr>{" "}{b.cancelReason}</p>}
        {asking && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Input tone="light" aria-label={tr("Reason (sent to the customer)")} placeholder={tr("Reason (sent to the customer)")} value={reason} onChange={(e) => setReason(e.target.value)} className="max-w-xs" />
            <Button size="sm" variant="danger" loading={busy === asking} disabled={reason.trim().length < 3}
              onClick={() => run(asking, `/bookings/${b.id}/${asking}`, { reason }, asking === "decline" ? "Request declined" : "Booking cancelled")}><Tr>{asking === "decline" ? "Decline" : "Cancel booking"}</Tr></Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(null)}><Tr>{"Back"}</Tr></Button>
          </div>
        )}
      </div>
      {!asking && active && (
        <div className="flex flex-wrap gap-2">
          {b.status === "requested" && <Button size="sm" icon={<CheckCircle2 className="size-4" aria-hidden />} loading={busy === "confirm"} onClick={() => run("confirm", `/bookings/${b.id}/confirm`, {}, "Booking confirmed")}><Tr>{"Confirm"}</Tr></Button>}
          {b.status === "requested" && <Button size="sm" variant="outline-light" onClick={() => setAsking("decline")}><Tr>{"Decline"}</Tr></Button>}
          {b.status === "confirmed" && started && <Button size="sm" icon={<CheckCircle2 className="size-4" aria-hidden />} loading={busy === "complete"} onClick={() => run("complete", `/bookings/${b.id}/complete`, {}, "Marked completed")}><Tr>{"Completed"}</Tr></Button>}
          {b.status === "confirmed" && started && <Button size="sm" variant="outline-light" icon={<UserX className="size-4" aria-hidden />} loading={busy === "no_show"} onClick={() => run("no_show", `/bookings/${b.id}/no-show`, {}, "Marked as missed")}><Tr>{"Didn't show"}</Tr></Button>}
          {!started && <Button size="sm" variant="ghost" icon={<CalendarX2 className="size-4" aria-hidden />} onClick={() => setAsking("cancel")}><Tr>{"Cancel"}</Tr></Button>}
        </div>
      )}
    </div>
  );
}

export function HoursEditor({ businessId, initial, canEdit }: { businessId: string; initial: OpeningHoursDto; canEdit: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const zones = useMemo(() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return [initial.timeZone]; } }, [initial.timeZone]);
  const [timeZone, setTimeZone] = useState(initial.timeZone);
  const [hours, setHours] = useState(initial.hours);
  const [closures, setClosures] = useState(initial.closures);
  const [newClosure, setNewClosure] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api(`/businesses/${businessId}/opening-hours`, { method: "PUT", body: { timeZone, hours, closures } });
      toast("success", tr("Opening hours saved"));
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset disabled={!canEdit} className="space-y-4">
      <Field tone="light" label={tr("Time zone")}>{(p) => <Select {...p} tone="light" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}</Select>}</Field>
      <div className="space-y-2">
        {DAYS.map((name, weekday) => {
          const rows = hours.map((h, i) => ({ ...h, i })).filter((h) => h.weekday === weekday);
          return (
            <div key={name} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-24 font-medium text-ink-800"><Tr>{name}</Tr></span>
              {rows.length === 0 && <span className="text-ink-500"><Tr>{"Closed"}</Tr></span>}
              {rows.map((h) => (
                <span key={h.i} className="flex items-center gap-1">
                  <Input tone="light" type="time" aria-label={`${name} opens`} value={h.opens} onChange={(e) => setHours(hours.map((x, j) => (j === h.i ? { ...x, opens: e.target.value } : x)))} className="h-9 w-28" />
                  <span aria-hidden>–</span>
                  <Input tone="light" type="time" aria-label={`${name} closes`} value={h.closes === "24:00" ? "23:59" : h.closes} onChange={(e) => setHours(hours.map((x, j) => (j === h.i ? { ...x, closes: e.target.value } : x)))} className="h-9 w-28" />
                  <button type="button" aria-label={`Remove ${name} hours`} onClick={() => setHours(hours.filter((_, j) => j !== h.i))} className="rounded-full p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-900"><Trash2 className="size-4" aria-hidden /></button>
                </span>
              ))}
              <button type="button" onClick={() => setHours([...hours, { weekday, opens: "09:00", closes: "17:00" }])} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50">
                <Plus className="size-3.5" aria-hidden /><Tr>{"Add hours"}</Tr><span className="sr-only">{" "}<Tr>{"on"}</Tr>{" "}{name}</span>
              </button>
            </div>
          );
        })}
      </div>
      <div>
        <p className="text-sm font-medium text-ink-800"><Tr>{"Closed dates"}</Tr></p>
        <div className="mt-2 flex flex-wrap gap-2">
          {closures.map((c) => (
            <span key={c.day} className="inline-flex items-center gap-1 rounded-full bg-ink-100 px-3 py-1 text-sm text-ink-800">
              {c.day}<button type="button" aria-label={`Reopen ${c.day}`} onClick={() => setClosures(closures.filter((x) => x.day !== c.day))} className="text-ink-500 hover:text-ink-900"><Trash2 className="size-3.5" aria-hidden /></button>
            </span>
          ))}
          <Input tone="light" type="date" aria-label={tr("Add a closed date")} value={newClosure} onChange={(e) => setNewClosure(e.target.value)} className="h-9 w-44" />
          <Button size="sm" variant="outline-light" disabled={!newClosure} onClick={() => { setClosures([...closures, { day: newClosure }]); setNewClosure(""); }}><Tr>{"Add"}</Tr></Button>
        </div>
      </div>
      {error && <p className="text-[13px] font-medium text-danger-500" role="alert">{error}</p>}
      {canEdit && <Button loading={saving} onClick={save}><Tr>{"Save hours"}</Tr></Button>}
    </fieldset>
  );
}

export function ServiceSettings({ service, canEdit, hasHours }: { service: ProductDto; canEdit: boolean; hasHours: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const b = service.booking!;
  const [v, setV] = useState({ ...b });
  const [saving, setSaving] = useState(false);
  const num = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: Number(e.target.value) || 0 });
  async function save() {
    setSaving(true);
    try { await api(`/products/${service.id}/booking-settings`, { method: "PUT", body: v }); toast("success", `${service.title}: saved`); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); }
    finally { setSaving(false); }
  }
  return (
    <fieldset disabled={!canEdit} className="rounded-2xl p-4 ring-1 ring-ink-100">
      <legend className="px-1 font-semibold text-ink-950">{service.title} <span className="font-normal text-ink-600">· {service.durationMinutes}{" "}<Tr>{"min"}</Tr></span></legend>
      <Checkbox tone="light" label={tr("Customers can book online")} checked={v.bookable} disabled={!hasHours && !v.bookable} onChange={(e) => setV({ ...v, bookable: e.target.checked })} />
      {!hasHours && <p className="mt-1 text-xs text-ink-600"><Tr>{"Set opening hours first."}</Tr></p>}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field tone="light" label={tr("Minimum notice (hours)")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.minNoticeHours} onChange={num("minNoticeHours")} />}</Field>
        <Field tone="light" label={tr("Book up to (days ahead)")}>{(p) => <Input {...p} tone="light" type="number" min={1} value={v.maxAdvanceDays} onChange={num("maxAdvanceDays")} />}</Field>
        <Field tone="light" label={tr("Break after each (minutes)")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.bufferMinutes} onChange={num("bufferMinutes")} />}</Field>
        <Field tone="light" label={tr("Free changes until (hours before)")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.cancelHours} onChange={num("cancelHours")} />}</Field>
      </div>
      <div className="mt-3"><Checkbox tone="light" label={tr("Confirm bookings automatically")} checked={v.autoConfirm} onChange={(e) => setV({ ...v, autoConfirm: e.target.checked })} /></div>
      {canEdit && <Button size="sm" className="mt-3" loading={saving} onClick={save}><Tr>{"Save"}</Tr></Button>}
    </fieldset>
  );
}
