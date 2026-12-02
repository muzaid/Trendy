import { formatMoney, FORMAT_LABELS } from "@vybe/domain";
import { Trophy } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { STATUS_LABEL } from "@/lib/competition-types";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { CompetitionStatus } from "@vybe/domain";
import { NewCompetitionButton } from "./new-button";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Competitions" };

interface Row {
  id: string; title: string; format: keyof typeof FORMAT_LABELS; status: CompetitionStatus; startAt: string | null; endAt: string | null; currency: string;
  liabilityMinor: number; riskTier: string; reviewNote: string | null; entries?: { total: number; accepted: number; pending: number };
}

const tone: Partial<Record<CompetitionStatus, "success" | "warning" | "info" | "neutral" | "danger" | "gold">> = {
  active: "success", review_pending: "warning", scheduled: "info", submission_closed: "warning", judging: "warning", finalized: "gold", cancelled: "danger",
};

export default async function CompetitionsPage({ params }: { params: Promise<{ businessId: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const p = ws.membership.permissions;
  const canManage = p.includes("campaigns.manage") && ws.business.status === "active";
  const header = (
    <PageHeader
      title={tr("Competitions")}
      description="Run challenges with ranked prizes and a guaranteed reward for every eligible finisher. Every prize is tracked from launch to delivery."
      actions={canManage ? <NewCompetitionButton businessId={businessId} /> : undefined}
    />
  );
  if (!["campaigns.manage", "competitions.judge", "analytics.view"].some((x) => p.includes(x as never))) return <>{header}<PermissionDenied what="competitions" /></>;
  const { data } = await serverApi<{ data: Row[] }>(`/businesses/${businessId}/competitions`);

  return (
    <>
      {header}
      {data.length === 0 ? (
        <EmptyState icon={<Trophy className="size-6" aria-hidden />} title={tr("Launch your first competition")} action={canManage ? <NewCompetitionButton businessId={businessId} /> : undefined}><Tr>{"The builder walks you through eligibility, prizes, the participant reward and the checks needed before launch."}</Tr></EmptyState>
      ) : (
        <Panel>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-start text-sm">
              <thead className="text-xs tracking-wide text-ink-500 uppercase">
                <tr><th scope="col" className="pb-3"><Tr>{"Competition"}</Tr></th><th scope="col" className="pb-3"><Tr>{"Status"}</Tr></th><th scope="col" className="pb-3"><Tr>{"Dates"}</Tr></th><th scope="col" className="pb-3 text-end"><Tr>{"Entries"}</Tr></th><th scope="col" className="pb-3 text-end"><Tr>{"Prize liability"}</Tr></th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.map((c) => (
                  <tr key={c.id} className="hover:bg-ink-50/60">
                    <td className="py-3 pe-4">
                      <Link href={`/studio/${businessId}/competitions/${c.id}`} className="font-semibold text-ink-900 hover:underline"><Tr>{String(c.title ?? "")}</Tr></Link>
                      <p className="text-xs text-ink-500">{FORMAT_LABELS[c.format] ?? c.format}<Tr>{c.reviewNote && c.status === "draft" ? " · Changes requested" : ""}</Tr></p>
                    </td>
                    <td className="py-3 pe-4"><Badge tone={tone[c.status] ?? "neutral"}><Tr>{String(STATUS_LABEL[c.status] ?? "")}</Tr></Badge></td>
                    <td className="py-3 pe-4 whitespace-nowrap text-ink-600">
                      {c.startAt ? new Date(c.startAt).toLocaleDateString(loc, { month: "short", day: "numeric" }) : "—"} – {c.endAt ? new Date(c.endAt).toLocaleDateString(loc, { month: "short", day: "numeric" }) : "—"}
                    </td>
                    <td className="py-3 pe-4 text-end tabular-nums">
                      {c.entries?.total ?? 0}{c.entries?.pending ? <span className="ms-1 text-xs font-semibold text-warning-500">({c.entries.pending}{" "}<Tr>{"to review)"}</Tr></span> : null}
                    </td>
                    <td className="py-3 text-end tabular-nums text-ink-700">{formatMoney(c.liabilityMinor, c.currency)} <span className="text-xs text-ink-400">· <Tr>{c.riskTier}</Tr></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
