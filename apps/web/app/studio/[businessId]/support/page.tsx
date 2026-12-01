import clsx from "clsx";
import { LifeBuoy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { StatusPill } from "@/components/support/case-thread";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { SupportCaseSummary } from "@/lib/support-types";
import { loadWorkspace } from "@/lib/workspace";

export const metadata = { title: "Support cases" };

const VIEWS = [["active", "Active"], ["resolved", "Resolved & closed"], ["all", "All"]] as const;

export default async function StudioSupportPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ status?: string }> }) {
  const { businessId } = await params;
  const { status: s } = await searchParams;
  const status = VIEWS.some(([k]) => k === s) ? s! : "active";
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).support_center) notFound();
  const header = (
    <PageHeader title="Support cases" description="Customer cases about your products, services, competitions and prizes. Reply before the response deadline — after it, customers can escalate to VYBE." />
  );
  const perms = ws.membership.permissions;
  if (!perms.includes("inbox.reply") && !perms.includes("fulfillment.manage")) return <>{header}<PermissionDenied what="support cases" /></>;
  const { data } = await serverApi<{ data: SupportCaseSummary[] }>(`/businesses/${businessId}/support-cases?status=${status}`);
  return (
    <>
      {header}
      <nav className="mb-4 flex gap-1" aria-label="Filter cases">
        {VIEWS.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?status=${k}`} aria-current={status === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", status === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>{label}</Link>
        ))}
      </nav>
      <Panel>
        {data.length === 0 ? (
          <EmptyState icon={<LifeBuoy className="size-6" aria-hidden />} title={status === "active" ? "No open cases" : "Nothing here"}>
            When a customer reports a problem with something from your business, it appears here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-ink-100">
            {data.map((c) => (
              <li key={c.id}>
                <Link href={`/studio/${businessId}/support/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-ink-50">
                  <span className="font-mono text-xs font-semibold text-ink-600">{c.reference}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink-950">{c.subject}</span>
                  <span className="text-xs text-ink-600">{c.categoryLabel}</span>
                  <StatusPill status={c.status} label={c.statusLabel} />
                  {c.overdue && <span className="text-xs font-semibold text-danger-500">Overdue</span>}
                  {c.respondBy && !c.overdue && c.status === "awaiting_business" && <span className="text-xs text-ink-600">Reply by <LocalTime iso={c.respondBy} /></span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
