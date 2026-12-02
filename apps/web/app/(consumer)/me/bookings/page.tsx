import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/ui/feedback";
import { getFlags, getT } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import type { BookingDto } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "My bookings" };

export default async function MyBookings({ searchParams }: { searchParams: Promise<{ when?: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const { when: w } = await searchParams;
  const when = w === "past" ? "past" : "upcoming";
  await requireMe("/me/bookings");
  if (!(await getFlags()).bookings) notFound();
  const t = await getT();
  const { data } = await serverApi<{ data: BookingDto[] }>(`/me/bookings?when=${when}`);
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold">{t("nav.bookings")}</h1>
      <nav className="mt-6 flex gap-1" aria-label={tr("Bookings")}>
        {([["upcoming", "Upcoming"], ["past", "Past & cancelled"]] as const).map(([k, label]) => (
          <Link scroll={false} key={k} href={`?when=${k}`} aria-current={when === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", when === k ? "bg-white text-ink-950" : "text-ink-300 hover:bg-white/10")}><Tr>{label}</Tr></Link>
        ))}
      </nav>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-6" icon={<CalendarDays className="size-6" aria-hidden />} title={tr(when === "upcoming" ? "No upcoming bookings" : "Nothing here yet")}><Tr>{"Services you can book online show a “Book a time” calendar on their page."}</Tr></EmptyState>
      ) : (
        <ul className="mt-6 space-y-2">
          {data.map((b) => (
            <li key={b.id}>
              <Link href={`/me/bookings/${b.id}`} className="flex items-center gap-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 hover:bg-white/[0.06]">
                <span className="w-20 shrink-0 text-center">
                  <span className="block text-xs font-semibold text-ink-300 uppercase">{new Date(`${b.localDay}T12:00:00Z`).toLocaleDateString(loc, { month: "short", timeZone: "UTC" })}</span>
                  <span className="block font-display text-2xl font-bold">{Number(b.localDay.slice(8))}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{b.service}</span>
                  <span className="block text-sm text-ink-300"><bdi>{b.business.name}</bdi> · {b.localTime} ({b.timeZone.replaceAll("_", " ")}){b.priceMinor !== null && ` · ${formatMoney(b.priceMinor, b.currency)}`}</span>
                </span>
                <span className={clsx("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", b.status === "confirmed" ? "bg-volt-400 text-ink-950" : b.status === "requested" ? "bg-gold-400 text-ink-950" : "bg-white/10 text-ink-200")}>{b.statusLabel}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
