import { formatMoney } from "@vybe/domain";
import { CreditCard, Receipt } from "lucide-react";
import { Panel, PageHeader, PermissionDenied } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Billing" };

interface Billing {
  plan: { name: string; description: string };
  paymentProvider: { connected: boolean; note: string };
  statements: { id: string; month: string; currency: string; status: "open" | "not_charged"; totalMinor: number; impressions: number; lines: { campaignId: string; name: string; impressions: number; clicks: number; spentMinor: number }[] }[];
}

const monthName = (m: string, loc: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(loc, { month: "long", year: "numeric", timeZone: "UTC" });

export default async function BillingPage({ params }: { params: Promise<{ businessId: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const header = <PageHeader title={tr("Billing")} description="Your plan, ad spend statements and payment method." />;
  if (!ws.membership.permissions.includes("business.billing.manage")) return <>{header}<PermissionDenied what="billing (owners only)" /></>;
  const b = await serverApi<Billing>(`/businesses/${businessId}/billing`);
  return (
    <>
      {header}
      <div className="space-y-6">
        <Alert kind="info" title={tr("Nothing is charged yet")}>{b.paymentProvider.note}{" "}<Tr>{"When billing goes live you'll be asked to add a payment method and accept terms before any charge."}</Tr></Alert>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Panel title={tr("Plan")}>
            <p className="font-display text-2xl font-bold text-ink-950">{b.plan.name}</p>
            <p className="mt-1 text-sm text-ink-600">{b.plan.description}</p>
          </Panel>
          <Panel title={tr("Payment method")}>
            <p className="flex items-center gap-2 text-sm text-ink-600"><CreditCard className="size-5 text-ink-400" aria-hidden /><Tr>{"No payment provider connected yet — payment methods can't be added."}</Tr></p>
          </Panel>
        </div>
        <Panel title={tr("Ad spend statements")}>
          {b.statements.length === 0 ? (
            <EmptyState icon={<Receipt className="size-6" aria-hidden />} title={tr("No ad spend yet")}><Tr>{"Statements appear here once your ads deliver."}</Tr></EmptyState>
          ) : (
            <ul className="space-y-5">
              {b.statements.map((s) => (
                <li key={s.id} className="rounded-2xl p-4 ring-1 ring-ink-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink-950">{monthName(s.month, loc)} · {s.currency}</p>
                    <Badge tone={s.status === "open" ? "info" : "neutral"}><Tr>{s.status === "open" ? "Current month" : "Not charged"}</Tr></Badge>
                    <p className="ms-auto font-display text-xl font-bold text-ink-950 tabular-nums">{formatMoney(s.totalMinor, s.currency)}</p>
                  </div>
                  <table className="mt-3 w-full text-start text-sm">
                    <caption className="sr-only"><Tr>{"Spend by campaign for"}</Tr>{" "}{monthName(s.month, loc)}</caption>
                    <thead className="text-xs tracking-wide text-ink-500 uppercase"><tr><th className="py-1.5 font-semibold"><Tr>{"Campaign"}</Tr></th><th className="py-1.5 text-end font-semibold"><Tr>{"Impressions"}</Tr></th><th className="py-1.5 text-end font-semibold"><Tr>{"Clicks"}</Tr></th><th className="py-1.5 text-end font-semibold"><Tr>{"Spend"}</Tr></th></tr></thead>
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
