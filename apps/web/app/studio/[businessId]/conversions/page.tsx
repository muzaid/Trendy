import { AD_OBJECTIVE_LABEL, formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { ConversionsReport } from "@/lib/x5-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Conversions" };

export default async function ConversionsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ days?: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const { days: d } = await searchParams;
  const days = ["7", "30", "90"].includes(d ?? "") ? Number(d) : 30;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).conversion_tracking) notFound();
  const header = <PageHeader title={tr("Conversions")} description="Purchases your store reported back for ads and creator codes. Only signed reports count, so these numbers are exactly what your store sent." />;
  if (!ws.membership.permissions.includes("analytics.view")) return <>{header}<PermissionDenied what="conversions" /></>;
  const r = await serverApi<ConversionsReport>(`/businesses/${businessId}/conversions?days=${days}`);
  const max = Math.max(1, ...r.daily.map((x) => x.adPurchases + x.affiliatePurchases));
  const totalPurchases = r.daily.reduce((a, x) => a + x.adPurchases + x.affiliatePurchases, 0);

  return (
    <>
      {header}
      <div className="space-y-6">
        <Alert kind="info" title={tr("Reported, not observed")}>{r.note}</Alert>
        {!r.postbackKey && (
          <Alert kind="warning" title={tr("Your store isn't connected yet")}><Tr>{"Create a postback key on the Affiliates page, then have your checkout send purchases to VYBE."}</Tr>{" "}<Link href={`/studio/${businessId}/affiliates`} className="font-semibold underline"><Tr>{"Set up postbacks"}</Tr></Link>
          </Alert>
        )}
        <nav aria-label={tr("Time range")} className="flex gap-1.5">
          {[7, 30, 90].map((n) => (
            <Link scroll={false} key={n} href={`/studio/${businessId}/conversions?days=${n}`} aria-current={n === days ? "page" : undefined}
              className={clsx("rounded-full px-3 py-1 text-sm font-semibold ring-1", n === days ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}><Tr>{"Last"}</Tr>{" "}{n}{" "}<Tr>{"days"}</Tr></Link>
          ))}
        </nav>

        <Panel title={tr("Totals")}>
          {r.totals.length === 0 ? (
            <EmptyState icon={<ShoppingCart className="size-6" aria-hidden />} title={tr("No purchases reported in this period")}><Tr>{"Reported purchases from ads and creator codes appear here."}</Tr></EmptyState>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only"><Tr>{"Reported purchases by currency and source"}</Tr></caption>
                <thead className="text-start text-xs text-ink-500"><tr>
                  <th scope="col" className="py-2 text-start font-medium"><Tr>{"Currency"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Ad purchases"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Ad value"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Ad refunds"}</Tr></th>
                  <th scope="col" className="text-end font-medium"><Tr>{"Creator-code purchases"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Creator-code value"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Commission owed"}</Tr></th>
                </tr></thead>
                <tbody className="divide-y divide-ink-100 tabular-nums">
                  {r.totals.map((t) => (
                    <tr key={t.currency}>
                      <th scope="row" className="py-2 text-start font-semibold text-ink-900">{t.currency}</th>
                      <td className="text-end">{t.adPurchases}</td><td className="text-end">{formatMoney(t.adValueMinor, t.currency)}</td><td className="text-end">{t.adRefundsMinor ? `−${formatMoney(t.adRefundsMinor, t.currency)}` : "—"}</td>
                      <td className="text-end">{t.affiliatePurchases}</td><td className="text-end">{formatMoney(t.affiliateValueMinor, t.currency)}</td><td className="text-end">{formatMoney(t.commissionMinor, t.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-500"><Tr>{"Amounts stay in the currency your store reported; nothing is converted."}</Tr></p>
            </div>
          )}
        </Panel>

        <Panel title={tr("Purchases per day")}>
          <div className="flex h-28 items-end gap-0.5" role="img" aria-label={`${tr(`${totalPurchases} reported purchases in the last ${days} days.`)} ${r.daily.filter((x) => x.adPurchases + x.affiliatePurchases > 0).map((x) => tr(`${x.day}: ${x.adPurchases} from ads, ${x.affiliatePurchases} from creator codes`)).join("; ") || tr("None.")}`}>
            {r.daily.map((x) => (
              <div key={x.day} className="flex flex-1 flex-col justify-end" title={tr(`${x.day}: ${x.adPurchases} ads, ${x.affiliatePurchases} creator codes`)}>
                <div style={{ height: `${(x.affiliatePurchases / max) * 100}%`, background: "#a1a7c3" }} />
                <div style={{ height: `${(x.adPurchases / max) * 100}%`, background: "#2a78d6" }} />
              </div>
            ))}
          </div>
          <p className="mt-2 flex gap-4 text-xs text-ink-600">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "#2a78d6" }} aria-hidden /><Tr>{"Ads"}</Tr></span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "#a1a7c3" }} aria-hidden /><Tr>{"Creator codes"}</Tr></span>
          </p>
        </Panel>

        <Panel title={tr("Campaigns")} action={<ButtonLink href={`/studio/${businessId}/ads`} size="sm" variant="outline-light"><Tr>{"All ads"}</Tr></ButtonLink>}>
          {r.campaigns.length === 0 ? <p className="text-sm text-ink-600"><Tr>{"No campaigns yet."}</Tr></p> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <caption className="sr-only"><Tr>{"Results per campaign, all time"}</Tr></caption>
                <thead className="text-xs text-ink-500"><tr>
                  <th scope="col" className="py-2 text-start font-medium"><Tr>{"Campaign"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Impressions"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Taps"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Tap rate"}</Tr></th>
                  <th scope="col" className="text-end font-medium"><Tr>{"Purchases"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Value"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Cost per purchase"}</Tr></th><th scope="col" className="text-end font-medium"><Tr>{"Purchase rate"}</Tr></th>
                </tr></thead>
                <tbody className="divide-y divide-ink-100 tabular-nums">
                  {r.campaigns.map((c) => (
                    <tr key={c.id}>
                      <th scope="row" className="py-2 text-start font-medium text-ink-900">{c.name}<span className="block text-xs font-normal text-ink-500">{AD_OBJECTIVE_LABEL[c.objective as keyof typeof AD_OBJECTIVE_LABEL] ?? c.objective} · {c.status}</span></th>
                      <td className="text-end">{c.impressions.toLocaleString("en")}</td><td className="text-end">{c.clicks.toLocaleString("en")}</td><td className="text-end">{c.metrics.ctr != null ? `${c.metrics.ctr}%` : "—"}</td>
                      <td className="text-end"><Tr>{c.tracksConversions ? c.conversions : "Not tracked"}</Tr></td>
                      <td className="text-end">{c.tracksConversions ? formatMoney(c.conversionValueMinor, c.currency) : "—"}</td>
                      <td className="text-end">{c.metrics.costPerConversionMinor != null ? formatMoney(c.metrics.costPerConversionMinor, c.currency) : "—"}</td>
                      <td className="text-end">{c.metrics.conversionRate != null ? `${c.metrics.conversionRate}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-500"><Tr>{"Rates appear after 100 impressions (tap rate) and 20 taps (purchase rate); small numbers swing too much to be useful. Only purchase campaigns count purchases."}</Tr></p>
            </div>
          )}
        </Panel>

        <Panel title={tr("How your store reports a purchase")}>
          <div className="space-y-2 text-sm text-ink-700">
            <p><Tr>{"When someone taps a purchase ad and then opens your checkout from VYBE, the checkout URL gets"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">vybe_adclick</code><Tr>{". Save it with the order. After the order is paid, send:"}</Tr></p>
            <pre tabIndex={0} aria-label={tr("Example conversion postback request")} className="overflow-x-auto rounded-2xl bg-ink-950 p-4 text-xs text-ink-100">{`POST /api/v1/ads/conversions
Content-Type: application/json
X-Vybe-Business: ${businessId}
X-Vybe-Signature: hex(HMAC-SHA256(secret, raw body))

{"clickId":"vc_…","orderRef":"ORDER-1042","event":"purchase",
 "amountMinor":4500,"currency":"USD","occurredAt":"2026-12-01T10:15:00Z"}`}</pre>
            <p><Tr>{"Use the same postback key as creator codes. Report in the campaign's currency, and only purchases within the campaign's window (1, 7 or 28 days after the tap) count. Send"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">&quot;event&quot;:&quot;refund&quot;</code>{" "}<Tr>{"with the same order reference to take it back. Repeats are ignored, so retries are safe."}</Tr></p>
          </div>
        </Panel>
      </div>
    </>
  );
}
