import clsx from "clsx";
import { LifeBuoy } from "lucide-react";
import Link from "next/link";
import { StatusPill } from "@/components/support/case-thread";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { staffApi } from "@/lib/server";
import type { SupportCaseSummary } from "@/lib/support-types";

export const metadata = { title: "Support" };

const VIEWS = [["queue", "Queue"], ["escalated", "Escalated"], ["overdue", "Overdue"], ["mine", "Assigned to me"], ["resolved", "Resolved"]] as const;
type View = (typeof VIEWS)[number][0];

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view: v } = await searchParams;
  const view: View = VIEWS.some(([k]) => k === v) ? (v as View) : "queue";
  const r = await staffApi<{ data: SupportCaseSummary[]; counts: { queue: number; escalated: number; overdue: number; unassigned: number } }>(`/admin/support?view=${view}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Support & disputes</h1>
      <p className="mt-2 max-w-2xl text-ink-600">
        Platform cases (accounts, safety, ads) and business cases escalated by customers or businesses. Business cases waiting for the business aren&apos;t in the queue until escalated.
      </p>
      <nav className="mt-6 flex flex-wrap gap-1" aria-label="Views">
        {VIEWS.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?view=${k}`} aria-current={view === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>
            {label}{k in r.counts ? ` (${r.counts[k as keyof typeof r.counts]})` : ""}
          </Link>
        ))}
      </nav>
      <div className="mt-4 rounded-3xl bg-white p-2 ring-1 ring-ink-100">
        {r.data.length === 0 ? (
          <EmptyState icon={<LifeBuoy className="size-6" aria-hidden />} title="Nothing in this view" />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-start text-xs text-ink-600">
              <tr><th className="p-3 text-start font-semibold">Case</th><th className="p-3 text-start font-semibold">Category</th><th className="p-3 text-start font-semibold">Status</th><th className="p-3 text-start font-semibold">Respond by</th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {r.data.map((c) => (
                <tr key={c.id} className="hover:bg-ink-50">
                  <td className="p-3">
                    <Link href={`/admin/support/${c.id}`} className="font-semibold text-ink-950 underline-offset-2 hover:underline">{c.subject}</Link>
                    <span className="block text-xs text-ink-600"><span className="font-mono">{c.reference}</span> · @{c.opener}{c.business ? ` → ${c.business}` : ""}{!c.assignedTo && view !== "resolved" ? " · unassigned" : ""}</span>
                  </td>
                  <td className="p-3 text-ink-700">{c.categoryLabel}{c.priority >= 3 && <span className="ms-2 rounded bg-danger-600 px-1.5 py-0.5 text-[10px] font-bold text-white">PRIORITY</span>}</td>
                  <td className="p-3"><StatusPill status={c.status} label={c.statusLabel} /></td>
                  <td className={clsx("p-3", c.overdue ? "font-semibold text-danger-500" : "text-ink-700")}>{c.respondBy ? <LocalTime iso={c.respondBy} /> : "—"}{c.overdue && " · overdue"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
