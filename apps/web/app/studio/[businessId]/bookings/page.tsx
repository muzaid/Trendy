import clsx from "clsx";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { ProductDto } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import type { BookingDto, OpeningHoursDto } from "@/lib/x2-types";
import { BookingList, HoursEditor, ServiceSettings } from "./manage";

export const metadata = { title: "Bookings" };

const VIEWS = [["upcoming", "Upcoming"], ["requests", "Requests"], ["past", "Past & cancelled"], ["setup", "Hours & services"]] as const;

export default async function BookingsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ view?: string }> }) {
  const { businessId } = await params;
  const { view: v } = await searchParams;
  const view = VIEWS.some(([k]) => k === v) ? v! : "upcoming";
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).bookings) notFound();
  const perms = ws.membership.permissions;
  const header = <PageHeader title="Bookings" description="Appointments for your services. Times are in your business's time zone; customers see their own." />;
  if (!perms.includes("catalog.manage") && !perms.includes("inbox.reply")) return <>{header}<PermissionDenied what="bookings" /></>;

  const list = view === "setup" ? null : await serverApi<{ data: BookingDto[]; counts: { requests: number }; timeZone: string }>(`/businesses/${businessId}/bookings?view=${view}`);
  const hours = await serverApi<OpeningHoursDto>(`/businesses/${businessId}/opening-hours`);
  const services = view === "setup" ? (await serverApi<{ data: ProductDto[] }>(`/businesses/${businessId}/catalog?status=all`)).data.filter((p) => p.kind === "service") : [];
  const canSetup = perms.includes("catalog.manage");

  return (
    <>
      {header}
      {hours.hours.length === 0 && <Alert kind="info" className="mb-4" title="Set your opening hours to take bookings">Add the hours you take appointments, then turn on booking for each service under <Link href="?view=setup" className="underline">Hours &amp; services</Link>.</Alert>}
      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Bookings views">
        {VIEWS.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?view=${k}`} aria-current={view === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>
            {label}{k === "requests" && list && list.counts.requests > 0 ? ` (${list.counts.requests})` : ""}
          </Link>
        ))}
      </nav>
      {view === "setup" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Panel title="Opening hours"><HoursEditor businessId={businessId} initial={hours} canEdit={canSetup} /></Panel>
          <Panel title="Bookable services">
            {services.length === 0
              ? <p className="text-sm text-ink-600">You don&apos;t have any services yet. <Link href={`/studio/${businessId}/products/new`} className="underline">Add a service</Link> (choose “Service” as the type).</p>
              : <div className="space-y-4">{services.map((s) => <ServiceSettings key={s.id} service={s} canEdit={canSetup} hasHours={hours.hours.length > 0} />)}</div>}
          </Panel>
        </div>
      ) : (
        <Panel><BookingList bookings={list!.data} timeZone={list!.timeZone} empty={view === "requests" ? "No requests waiting." : view === "upcoming" ? "No upcoming bookings." : "Nothing here yet."} /></Panel>
      )}
    </>
  );
}
