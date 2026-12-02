import { ScrollText } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { auditLabel } from "@/lib/format";
import { serverApi } from "@/lib/server";
import type { AuditEntry } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { LocalTime } from "@/components/ui/local-time";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ before?: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const { before } = await searchParams;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Activity log")} description="An append-only record of privileged actions in this workspace. Entries can't be edited or deleted." />;
  if (!ws.membership.permissions.includes("audit.view")) return <>{header}<PermissionDenied what="the activity log" /></>;

  const qs = new URLSearchParams({ limit: "30", ...(before && !Number.isNaN(Date.parse(before)) ? { before } : {}) });
  const { data, nextCursor } = await serverApi<{ data: AuditEntry[]; nextCursor: string | null }>(`/businesses/${businessId}/audit-logs?${qs}`);

  return (
    <>
      {header}
      {data.length === 0 ? (
        <EmptyState icon={<ScrollText className="size-6" aria-hidden />} title={tr("No activity yet")}><Tr>{"Actions like profile edits and team changes will appear here."}</Tr></EmptyState>
      ) : (
        <Panel>
          <div className="relative overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="text-xs tracking-wide text-ink-500 uppercase">
                <tr><th scope="col" className="pb-3 font-semibold"><Tr>{"Who"}</Tr></th><th scope="col" className="pb-3 font-semibold"><Tr>{"What"}</Tr></th><th scope="col" className="pb-3 font-semibold"><Tr>{"Details"}</Tr></th><th scope="col" className="pb-3 text-end font-semibold"><Tr>{"When"}</Tr></th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pe-4">
                      <span className="flex items-center gap-2.5 whitespace-nowrap">
                        <Avatar name={a.actor?.displayName ?? "System"} size={28} />
                        <span className="font-medium text-ink-900"><Tr>{a.actor?.displayName ?? "System"}</Tr></span>
                      </span>
                    </td>
                    <td className="py-3 pe-4 text-ink-700"><Tr>{auditLabel(a.action)}</Tr></td>
                    <td className="py-3 pe-4 text-ink-500">{describe(a)}</td>
                    <td className="py-3 text-end whitespace-nowrap text-ink-500">
                      <LocalTime iso={a.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(nextCursor || before) && (
            <div className="mt-5 flex justify-between border-t border-ink-100 pt-4 text-sm font-semibold">
              {before ? <Link href={`/studio/${businessId}/activity`} className="text-ink-600 hover:text-ink-900"><Tr>{"← Newest"}</Tr></Link> : <span />}
              {nextCursor && <Link href={`/studio/${businessId}/activity?before=${encodeURIComponent(nextCursor)}`} className="text-ink-600 hover:text-ink-900"><Tr>{"Older →"}</Tr></Link>}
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
