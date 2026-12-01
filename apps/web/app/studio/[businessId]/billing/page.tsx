import { formatMoney } from "@vybe/domain";
import { CreditCard, Receipt } from "lucide-react";
import { Panel, PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";

export const metadata = { title: "Billing" };

interface Billing {
  plan: { name: string; description: string };
  paymentProvider: { connected: boolean; note: string };
  statements: { id: string; month: string; currency: string; status: "open" | "not_charged"; totalMinor: number; impressions: number; lines: { campaignId: string; name: string; impressions: number; clicks: number; spentMinor: number }[] }[];
}

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function BillingPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title="Billing" description="Your plan, ad spend statements and payment method." />;
  if (!ws.membership.permissions.includes("business.billing.manage")) return <>{header}<PermissionDenied what="billing (owners only)" /></>;
  const b = await serverApi<Billing>(`/businesses/${businessId}/billing`);
  return (
    <>
      {header}
      <div className="space-y-6">
        <Alert kind="info" title="Nothing is charged yet">{b.paymentProvider.note} When billing goes live you&apos;ll be asked to add a payment method and accept terms before any charge.</Alert>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Panel title="Plan">
            <p className="font-display text-2xl font-bold text-ink-950">{b.plan.name}</p>
            <p className="mt-1 text-sm text-ink-600">{b.plan.description}</p>
          </Panel>
          <Panel title="Payment method">
            <p className="flex items-center gap-2 text-sm text-ink-600"><CreditCard className="size-5 text-ink-400" aria-hidden />No payment provider connected yet — payment methods can&apos;t be added.</p>
          </Panel>
        </div>
        <Panel title="Ad spend statements">
          {b.statements.length === 0 ? (
            <EmptyState icon={<Receipt className="size-6" aria-hidden />} title="No ad spend yet">Statements appear here once your ads deliver.</EmptyState>
          ) : (
            <ul className="space-y-5">
              {b.statements.map((s) => (
                <li key={s.id} className="rounded-2xl p-4 ring-1 ring-ink-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink-950">{monthName(s.month)} · {s.currency}</p>
                    <Badge tone={s.status === "open" ? "info" : "neutral"}>{s.status === "open" ? "Current month" : "Not charged"}</Badge>
                    <p className="ms-auto font-display text-xl font-bold text-ink-950 tabular-nums">{formatMoney(s.totalMinor, s.currency)}</p>
                  </div>
                  <table className="mt-3 w-full text-start text-sm">
                    <caption className="sr-only">Spend by campaign for {monthName(s.month)}</caption>
                    <thead className="text-xs tracking-wide text-ink-500 uppercase"><tr><th className="py-1.5 font-semibold">Campaign</th><th className="py-1.5 text-end font-semibold">Impressions</th><th className="py-1.5 text-end font-semibold">Clicks</th><th className="py-1.5 text-end font-semibold">Spend</th></tr></thead>
                    <tbody className="divide-y divide-ink-100">
                      {s.lines.map((l) => (
                        <tr key={l.campaignId}><td className="py-2 text-ink-800">{l.name}</td><td className="py-2 text-end tabular-nums">{l.impressions.toLocaleString("en")}</td><td className="py-2 text-end tabular-nums">{l.clicks.toLocaleString("en")}</td><td className="py-2 text-end font-semibold tabular-nums">{formatMoney(l.spentMinor, s.currency)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
