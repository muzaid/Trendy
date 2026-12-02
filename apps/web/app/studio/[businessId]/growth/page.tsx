import clsx from "clsx";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { GrowthScoreDto } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Growth Score" };

const band = (s: number) => (s >= 80 ? "Strong" : s >= 60 ? "Good" : s >= 40 ? "Building" : "Getting started");

export default async function GrowthPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).growth_score) notFound();
  const header = <PageHeader title={tr("Growth Score")} description="How complete, active, responsive and trustworthy your business is on VYBE — with what to do next." />;
  if (!ws.membership.permissions.includes("analytics.view")) return <>{header}<PermissionDenied what="the Growth Score" /></>;
  const g = await serverApi<GrowthScoreDto>(`/businesses/${businessId}/growth-score`);
  const max = Math.max(100, ...g.history.map((h) => h.score));
  return (
    <>
      {header}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
        <Panel>
          <div className="text-center">
            <p className="text-sm font-semibold text-ink-600"><Tr>{"Your score"}</Tr></p>
            <p className="font-display text-7xl font-extrabold text-ink-950">{g.score}<span className="text-2xl text-ink-500">/100</span></p>
            <p className="mt-1 font-semibold text-ink-800">{band(g.score)}</p>
          </div>
          {g.history.length > 1 && (
            <div className="mt-6">
              <p className="mb-2 text-xs font-semibold text-ink-600"><Tr>{"Last"}</Tr>{" "}{g.history.length}{" "}<Tr>{"days"}</Tr></p>
              <div className="flex h-16 items-end gap-0.5" role="img" aria-label={`Score history from ${g.history[0]!.score} to ${g.history.at(-1)!.score}`}>
                {g.history.map((h) => <span key={h.day} className="flex-1 rounded-t bg-volt-500" style={{ height: `${(h.score / max) * 100}%` }} title={`${h.day}: ${h.score}`} />)}
              </div>
            </div>
          )}
          {g.history.length <= 1 && <p className="mt-6 text-xs text-ink-600"><Tr>{"History builds up as we record your score each day."}</Tr></p>}
          <Alert kind="info" className="mt-6">{g.note}</Alert>
        </Panel>
        <div className="space-y-4">
          {g.factors.map((f) => (
            <Panel key={f.key}>
              <div className="flex items-start gap-4">
                <div className="w-16 shrink-0 text-center">
                  <p className={clsx("font-display text-2xl font-bold", f.score === null ? "text-ink-500" : "text-ink-950")}>{f.score ?? "—"}</p>
                  <p className="text-[11px] text-ink-600"><Tr>{"weight"}</Tr>{" "}{f.weight}%</p>
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-lg font-semibold text-ink-950"><Tr>{String(f.label ?? "")}</Tr></h2>
                  {f.score !== null && <div className="mt-1 h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden><div className="h-full rounded-full bg-volt-500" style={{ width: `${f.score}%` }} /></div>}
                  <p className="mt-2 text-sm text-ink-700"><Tr>{f.explanation}</Tr><Tr>{f.score === null && " This factor isn't counted yet."}</Tr></p>
                  {f.actions.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-sm">{f.actions.map((a) => <li key={a} className="flex items-center gap-2 text-ink-800"><CircleDashed className="size-4 text-ink-500" aria-hidden /><Tr>{a}</Tr></li>)}</ul>
                  ) : f.score !== null && <p className="mt-2 flex items-center gap-2 text-sm text-success-500"><CheckCircle2 className="size-4" aria-hidden /><Tr>{"Nothing to do here right now."}</Tr></p>}
                </div>
              </div>
            </Panel>
          ))}
        </div>
      </div>
    </>
  );
}
