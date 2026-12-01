import { formatMoney } from "@vybe/domain";
import { ArrowLeft, CalendarPlus, MapPin } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewForm } from "@/components/reviews/review-form";
import { LocalTime } from "@/components/ui/local-time";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import type { BookingActionName, BookingDto } from "@/lib/x2-types";
import { CustomerActions } from "./actions";
import { Tr } from "@/components/i18n/tr";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Booking" };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const loc = await getFormatLocale();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireMe(`/me/bookings/${id}`);
  let r: { booking: BookingDto; side: "customer" | "business"; actions: BookingActionName[] };
  try {
    r = await serverApi(`/bookings/${id}`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 404) notFound();
    throw e;
  }
  const b = r.booking;
  const reviewable = b.status === "completed" && (await serverApi<{ data: { basisId: string }[] }>("/me/reviewable").catch(() => ({ data: [] }))).data.some((x) => x.basisId === b.id);
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/me/bookings" className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-300 hover:text-white"><ArrowLeft className="size-4" aria-hidden /><Tr>{"My bookings"}</Tr></Link>
      <div className="rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10">
        <p className="text-sm text-ink-300"><span className="font-mono">{b.reference}</span> · {b.statusLabel}</p>
        <h1 className="mt-1 font-display text-2xl font-bold">{b.service}</h1>
        <p className="mt-1 text-ink-200"><Link href={`/b/${b.business.slug}`} className="underline-offset-2 hover:underline"><bdi>{b.business.name}</bdi></Link></p>
        <p className="mt-4 font-display text-xl font-semibold">{new Date(`${b.localDay}T12:00:00Z`).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}{" "}<Tr>{"at"}</Tr>{" "}{b.localTime}</p>
        <p className="text-sm text-ink-300">{b.timeZone.replaceAll("_", " ")}{" "}<Tr>{"time · in your time:"}</Tr>{" "}<LocalTime iso={b.startAt} /></p>
        {b.priceMinor !== null && <p className="mt-2 text-sm text-ink-200">{formatMoney(b.priceMinor, b.currency)}{" "}<Tr>{"— paid at the business, not on VYBE."}</Tr></p>}
        {b.customerNote && <p className="mt-3 text-sm text-ink-300"><Tr>{"Your note: “"}</Tr>{b.customerNote}”</p>}
        {b.businessNote && <p className="mt-2 text-sm text-ink-200"><Tr>{"From"}</Tr>{" "}<bdi>{b.business.name}</bdi>: “{b.businessNote}”</p>}
        {b.cancelReason && <p className="mt-2 text-sm text-ink-300"><Tr>{b.status === "declined" ? "Declined" : "Cancelled"}</Tr>: {b.cancelReason}<Tr>{b.lateCancel && " (late cancellation)"}</Tr></p>}
        <div className="mt-5 flex flex-wrap gap-3 text-sm">
          <a href={`/api/v1/bookings/${b.id}/ics`} className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold ring-1 ring-white/15 hover:bg-white/10"><CalendarPlus className="size-4" aria-hidden /><Tr>{"Add to calendar"}</Tr></a>
          <Link href={`/b/${b.business.slug}?tab=about`} className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold ring-1 ring-white/15 hover:bg-white/10"><MapPin className="size-4" aria-hidden /><Tr>{"Business details"}</Tr></Link>
          <Link href={`/support?new=booking&product=${b.productId}&title=${encodeURIComponent(b.service)}`} className="inline-flex items-center rounded-full px-3.5 py-1.5 text-ink-300 hover:text-white"><Tr>{"Report a problem"}</Tr></Link>
        </div>
      </div>
      {r.actions.length > 0 && <CustomerActions booking={b} actions={r.actions} />}
      {reviewable && <div className="mt-6 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10"><ReviewForm basisType="booking" basisId={b.id} businessName={b.business.name} /></div>}
    </div>
  );
}
