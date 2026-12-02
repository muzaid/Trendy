import { CRM_STAGE_LABELS, CRM_STAGES } from "@vybe/domain";
import clsx from "clsx";
import { Contact } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { CrmContactDto } from "@/lib/x2-types";
import { NewLead } from "./new-lead";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Customers" };

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ stage?: string; q?: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const sp = await searchParams;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).crm) notFound();
  const header = <PageHeader title={tr("Customers")} description="Everyone who messaged, booked, joined your loyalty program or opened a support case — plus leads you add. Notes stay inside your team." />;
  if (!ws.membership.permissions.includes("inbox.reply")) return <>{header}<PermissionDenied what="customer records" /></>;
  const stage = CRM_STAGES.includes(sp.stage as never) ? sp.stage : undefined;
  const qs = new URLSearchParams({ ...(stage && { stage }), ...(sp.q && { q: sp.q }) }).toString();
  const r = await serverApi<{ data: CrmContactDto[]; counts: { lead: number; customer: number; inactive: number; followUpsDue: number } }>(`/businesses/${businessId}/customers${qs ? `?${qs}` : ""}`);
  return (
    <>
      {header}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1" aria-label={tr("Filter by stage")}>
          {[["", "All"], ...CRM_STAGES.map((s) => [s, `${tr(`${CRM_STAGE_LABELS[s]}s`)} (${r.counts[s]})`])].map(([k, label]) => (
            <Link scroll={false} key={k} href={k ? `?stage=${k}` : "?"} aria-current={(stage ?? "") === k ? "page" : undefined}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", (stage ?? "") === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}><Tr>{label}</Tr></Link>
          ))}
        </nav>
        <form className="flex gap-2" role="search">
          {stage && <input type="hidden" name="stage" value={stage} />}
          <input name="q" defaultValue={sp.q} aria-label={tr("Search customers")} placeholder={tr("Search name or handle")} className="h-10 rounded-full bg-white px-4 text-sm ring-1 ring-ink-200 focus:ring-2 focus:ring-ink-900 focus:outline-none" />
        </form>
      </div>
      {r.counts.followUpsDue > 0 && <p className="mb-4 rounded-2xl bg-warning-500/10 px-4 py-3 text-sm text-ink-900 ring-1 ring-warning-500/30">{r.counts.followUpsDue}{" "}<Tr>{"follow-up"}</Tr><Tr>{r.counts.followUpsDue > 1 ? "s are" : " is"}</Tr>{" "}<Tr>{"due."}</Tr></p>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
        <Panel>
          {r.data.length === 0 ? (
            <EmptyState icon={<Contact className="size-6" aria-hidden />} title={tr("No customers yet")}><Tr>{"People appear here when they message you, book, join your loyalty program or open a support case."}</Tr></EmptyState>
          ) : (
            <ul className="divide-y divide-ink-100">
              {r.data.map((c) => (
                <li key={c.id}>
                  <Link href={`/studio/${businessId}/customers/${c.id}`} className="flex items-center gap-3 py-3 hover:bg-ink-50">
                    <Avatar name={c.name} src={c.avatarUrl} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink-950">{c.name}</span>
                      <span className="block truncate text-xs text-ink-600">{c.handle ? `@${c.handle}` : c.email ?? c.phone}{" "}<Tr>{"· from"}</Tr>{" "}{c.source}</span>
                    </span>
                    {c.labels.slice(0, 2).map((l) => <span key={l} className="hidden rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-700 sm:inline">{l}</span>)}
                    <span className="w-20 text-end text-xs font-semibold text-ink-700"><Tr>{String(CRM_STAGE_LABELS[c.stage] ?? "")}</Tr></span>
                    <span className="hidden w-28 text-end text-xs text-ink-600 md:block"><LocalTime iso={c.lastInteractionAt} style="relative" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={tr("Add a lead")}><NewLead businessId={businessId} /></Panel>
      </div>
    </>
  );
}
