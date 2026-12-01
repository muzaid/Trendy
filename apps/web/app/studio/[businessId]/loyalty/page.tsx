import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { LoyaltyProgramDto, LoyaltyRewardDto } from "@/lib/x2-types";
import { Counter, Members, ProgramForm, Rewards } from "./tools";

export const metadata = { title: "Loyalty" };

export default async function LoyaltyPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).loyalty) notFound();
  const header = <PageHeader title="Loyalty" description="Reward returning customers with points they earn at your counter and from completed bookings. Customers join with one tap and show a member code." />;
  const perms = ws.membership.permissions;
  if (!perms.includes("inbox.reply") && !perms.includes("fulfillment.manage") && !perms.includes("campaigns.manage")) return <>{header}<PermissionDenied what="loyalty" /></>;
  const r = await serverApi<{ program: LoyaltyProgramDto | null; rewards: LoyaltyRewardDto[]; stats: { members: number; openRedemptions: number; usedRedemptions: number }; canEdit: boolean }>(`/businesses/${businessId}/loyalty`);
  return (
    <>
      {header}
      <Alert kind="info" className="mb-6" title="Before you launch">
        Points have no cash value on VYBE and nothing is charged. Check your local consumer and promotions rules, and make sure your terms say how points are earned, when they expire and how rewards are redeemed.
      </Alert>
      {r.program && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[["Members", r.stats.members], ["Reward codes waiting", r.stats.openRedemptions], ["Rewards used", r.stats.usedRedemptions]].map(([l, n]) => (
            <div key={l as string} className="rounded-3xl bg-white p-5 ring-1 ring-ink-100"><p className="text-sm text-ink-600">{l}</p><p className="font-display text-3xl font-bold text-ink-950">{n}</p></div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {r.program?.status === "active" && <Panel title="At the counter"><Counter businessId={businessId} program={r.program} /></Panel>}
        <Panel title={r.program ? "Program settings" : "Set up your program"}><ProgramForm businessId={businessId} program={r.program} canEdit={r.canEdit} /></Panel>
        {r.program && <Panel title="Rewards"><Rewards businessId={businessId} rewards={r.rewards} tiers={r.program.tiers} canEdit={r.canEdit} /></Panel>}
        {r.program && <Panel title="Members"><Members businessId={businessId} /></Panel>}
      </div>
    </>
  );
}
