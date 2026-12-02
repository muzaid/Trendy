import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { LoyaltyProgramDto, LoyaltyRewardDto } from "@/lib/x2-types";
import { Counter, Members, ProgramForm, Rewards } from "./tools";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Loyalty" };

export default async function LoyaltyPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).loyalty) notFound();
  const header = <PageHeader title={tr("Loyalty")} description="Reward returning customers with points they earn at your counter and from completed bookings. Customers join with one tap and show a member code." />;
  const perms = ws.membership.permissions;
  if (!perms.includes("inbox.reply") && !perms.includes("fulfillment.manage") && !perms.includes("campaigns.manage")) return <>{header}<PermissionDenied what="loyalty" /></>;
  const r = await serverApi<{ program: LoyaltyProgramDto | null; rewards: LoyaltyRewardDto[]; stats: { members: number; openRedemptions: number; usedRedemptions: number }; canEdit: boolean }>(`/businesses/${businessId}/loyalty`);
  return (
    <>
      {header}
      <Alert kind="info" className="mb-6" title={tr("Before you launch")}><Tr>{"Points have no cash value on VYBE and nothing is charged. Check your local consumer and promotions rules, and make sure your terms say how points are earned, when they expire and how rewards are redeemed."}</Tr></Alert>
      {r.program && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[["Members", r.stats.members], ["Reward codes waiting", r.stats.openRedemptions], ["Rewards used", r.stats.usedRedemptions]].map(([l, n]) => (
            <div key={l as string} className="rounded-3xl bg-white p-5 ring-1 ring-ink-100"><p className="text-sm text-ink-600"><Tr>{l}</Tr></p><p className="font-display text-3xl font-bold text-ink-950">{n}</p></div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {r.program?.status === "active" && <Panel title={tr("At the counter")}><Counter businessId={businessId} program={r.program} /></Panel>}
        <Panel title={tr(r.program ? "Program settings" : "Set up your program")}><ProgramForm businessId={businessId} program={r.program} canEdit={r.canEdit} /></Panel>
        {r.program && <Panel title={tr("Rewards")}><Rewards businessId={businessId} rewards={r.rewards} tiers={r.program.tiers} canEdit={r.canEdit} /></Panel>}
        {r.program && <Panel title={tr("Members")}><Members businessId={businessId} /></Panel>}
      </div>
    </>
  );
}
