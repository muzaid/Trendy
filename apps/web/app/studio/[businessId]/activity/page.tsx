import { ScrollText } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { auditLabel } from "@/lib/format";
import { serverApi } from "@/lib/server";
import type { AuditEntry } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ before?: string }> }) {
  const { businessId } = await params;
  const { before } = await searchParams;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title="Activity log" description="An append-only record of privileged actions in this workspace. Entries can't be edited or deleted." />;
  if (!ws.membership.permissions.includes("audit.view")) return <>{header}<PermissionDenied what="the activity log" /></>;

  const qs = new URLSearchParams({ limit: "30", ...(before && !Number.isNaN(Date.parse(before)) ? { before } : {}) });
  const { data, nextCursor } = await serverApi<{ data: AuditEntry[]; nextCursor: string | null }>(`/businesses/${businessId}/audit-logs?${qs}`);

  return (
    <>
      {header}
      {data.length === 0 ? (
        <EmptyState icon={<ScrollText className="size-6" aria-hidden />} title="No activity yet">Actions like profile edits and team changes will appear here.</EmptyState>
      ) : (
        <Panel>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs tracking-wide text-ink-500 uppercase">
                <tr><th scope="col" className="pb-3 font-semibold">Who</th><th scope="col" className="pb-3 font-semibold">What</th><th scope="col" className="pb-3 font-semibold">Details</th><th scope="col" className="pb-3 text-right font-semibold">When</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pr-4">
                      <span className="flex items-center gap-2.5 whitespace-nowrap">
                        <Avatar name={a.actor?.displayName ?? "System"} size={28} />
                        <span className="font-medium text-ink-900">{a.actor?.displayName ?? "System"}</span>
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-ink-700">{auditLabel(a.action)}</td>
                    <td className="py-3 pr-4 text-ink-500">{describe(a)}</td>
                    <td className="py-3 text-right whitespace-nowrap text-ink-500">
                      <time dateTime={a.createdAt}>{new Date(a.createdAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(nextCursor || before) && (
            <div className="mt-5 flex justify-between border-t border-ink-100 pt-4 text-sm font-semibold">
              {before ? <Link href={`/studio/${businessId}/activity`} className="text-ink-600 hover:text-ink-900">← Newest</Link> : <span />}
              {nextCursor && <Link href={`/studio/${businessId}/activity?before=${encodeURIComponent(nextCursor)}`} className="text-ink-600 hover:text-ink-900">Older →</Link>}
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

function describe(a: AuditEntry): string {
  const m = a.metadata ?? {};
  if (Array.isArray(m.fields)) return `Fields: ${(m.fields as string[]).join(", ")}`;
  if (typeof m.fromRole === "string" && typeof m.toRole === "string") return m.fromRole === m.toRole ? "Permissions adjusted" : `${m.fromRole} → ${m.toRole}`;
  if (typeof m.role === "string") return `Role: ${m.role}`;
  if (typeof m.slug === "string") return `/b/${m.slug}`;
  return "—";
}
