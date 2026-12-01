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

export const metadata = { title: "Conversions" };

export default async function ConversionsPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ days?: string }> }) {
  const { businessId } = await params;
  const { days: d } = await searchParams;
  const days = ["7", "30", "90"].includes(d ?? "") ? Number(d) : 30;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).conversion_tracking) notFound();
  const header = <PageHeader title="Conversions" description="Purchases your store reported back for ads and creator codes. Only signed reports count, so these numbers are exactly what your store sent." />;
  if (!ws.membership.permissions.includes("analytics.view")) return <>{header}<PermissionDenied what="conversions" /></>;
  const r = await serverApi<ConversionsReport>(`/businesses/${businessId}/conversions?days=${days}`);
  const max = Math.max(1, ...r.daily.map((x) => x.adPurchases + x.affiliatePurchases));
  const totalPurchases = r.daily.reduce((a, x) => a + x.adPurchases + x.affiliatePurchases, 0);

  return (
    <>
      {header}
      <div className="space-y-6">
        <Alert kind="info" title="Reported, not observed">{r.note}</Alert>
        {!r.postbackKey && (
          <Alert kind="warning" title="Your store isn't connected yet">
            Create a postback key on the Affiliates page, then have your checkout send purchases to VYBE. <Link href={`/studio/${businessId}/affiliates`} className="font-semibold underline">Set up postbacks</Link>
          </Alert>
        )}
        <nav aria-label="Time range" className="flex gap-1.5">
          {[7, 30, 90].map((n) => (
            <Link scroll={false} key={n} href={`/studio/${businessId}/conversions?days=${n}`} aria-current={n === days ? "page" : undefined}
              className={clsx("rounded-full px-3 py-1 text-sm font-semibold ring-1", n === days ? "bg-ink-950 text-white ring-ink-950" : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50")}>Last {n} days</Link>
          ))}
        </nav>

        <Panel title="Totals">
          {r.totals.length === 0 ? (
            <EmptyState icon={<ShoppingCart className="size-6" aria-hidden />} title="No purchases reported in this period">Reported purchases from ads and creator codes appear here.</EmptyState>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Reported purchases by currency and source</caption>
                <thead className="text-start text-xs text-ink-500"><tr>
                  <th scope="col" className="py-2 text-start font-medium">Currency</th><th scope="col" className="text-end font-medium">Ad purchases</th><th scope="col" className="text-end font-medium">Ad value</th><th scope="col" className="text-end font-medium">Ad refunds</th>
                  <th scope="col" className="text-end font-medium">Creator-code purchases</th><th scope="col" className="text-end font-medium">Creator-code value</th><th scope="col" className="text-end font-medium">Commission owed</th>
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
              <p className="mt-2 text-xs text-ink-500">Amounts stay in the currency your store reported; nothing is converted.</p>
            </div>
          )}
        </Panel>

        <Panel title="Purchases per day">
          <div className="flex h-28 items-end gap-0.5" role="img" aria-label={`${totalPurchases} reported purchases in the last ${days} days. ${r.daily.filter((x) => x.adPurchases + x.affiliatePurchases > 0).map((x) => `${x.day}: ${x.adPurchases} from ads, ${x.affiliatePurchases} from creator codes`).join("; ") || "None."}`}>
            {r.daily.map((x) => (
              <div key={x.day} className="flex flex-1 flex-col justify-end" title={`${x.day}: ${x.adPurchases} ads, ${x.affiliatePurchases} creator codes`}>
                <div style={{ height: `${(x.affiliatePurchases / max) * 100}%`, background: "#a1a7c3" }} />
                <div style={{ height: `${(x.adPurchases / max) * 100}%`, background: "#2a78d6" }} />
              </div>
            ))}
          </div>
          <p className="mt-2 flex gap-4 text-xs text-ink-600">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "#2a78d6" }} aria-hidden />Ads</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "#a1a7c3" }} aria-hidden />Creator codes</span>
          </p>
        </Panel>

        <Panel title="Campaigns" action={<ButtonLink href={`/studio/${businessId}/ads`} size="sm" variant="outline-light">All ads</ButtonLink>}>
          {r.campaigns.length === 0 ? <p className="text-sm text-ink-600">No campaigns yet.</p> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <caption className="sr-only">Results per campaign, all time</caption>
                <thead className="text-xs text-ink-500"><tr>
                  <th scope="col" className="py-2 text-start font-medium">Campaign</th><th scope="col" className="text-end font-medium">Impressions</th><th scope="col" className="text-end font-medium">Taps</th><th scope="col" className="text-end font-medium">Tap rate</th>
                  <th scope="col" className="text-end font-medium">Purchases</th><th scope="col" className="text-end font-medium">Value</th><th scope="col" className="text-end font-medium">Cost per purchase</th><th scope="col" className="text-end font-medium">Purchase rate</th>
                </tr></thead>
                <tbody className="divide-y divide-ink-100 tabular-nums">
                  {r.campaigns.map((c) => (
                    <tr key={c.id}>
                      <th scope="row" className="py-2 text-start font-medium text-ink-900">{c.name}<span className="block text-xs font-normal text-ink-500">{AD_OBJECTIVE_LABEL[c.objective as keyof typeof AD_OBJECTIVE_LABEL] ?? c.objective} · {c.status}</span></th>
                      <td className="text-end">{c.impressions.toLocaleString("en")}</td><td className="text-end">{c.clicks.toLocaleString("en")}</td><td className="text-end">{c.metrics.ctr != null ? `${c.metrics.ctr}%` : "—"}</td>
                      <td className="text-end">{c.tracksConversions ? c.conversions : "Not tracked"}</td>
                      <td className="text-end">{c.tracksConversions ? formatMoney(c.conversionValueMinor, c.currency) : "—"}</td>
                      <td className="text-end">{c.metrics.costPerConversionMinor != null ? formatMoney(c.metrics.costPerConversionMinor, c.currency) : "—"}</td>
                      <td className="text-end">{c.metrics.conversionRate != null ? `${c.metrics.conversionRate}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-500">Rates appear after 100 impressions (tap rate) and 20 taps (purchase rate); small numbers swing too much to be useful. Only purchase campaigns count purchases.</p>
            </div>
          )}
        </Panel>

        <Panel title="How your store reports a purchase">
          <div className="space-y-2 text-sm text-ink-700">
            <p>When someone taps a purchase ad and then opens your checkout from VYBE, the checkout URL gets <code className="rounded bg-ink-100 px-1">vybe_adclick</code>. Save it with the order. After the order is paid, send:</p>
            <pre tabIndex={0} aria-label="Example conversion postback request" className="overflow-x-auto rounded-2xl bg-ink-950 p-4 text-xs text-ink-100">{`POST /api/v1/ads/conversions
Content-Type: application/json
X-Vybe-Business: ${businessId}
X-Vybe-Signature: hex(HMAC-SHA256(secret, raw body))

{"clickId":"vc_…","orderRef":"ORDER-1042","event":"purchase",
 "amountMinor":4500,"currency":"USD","occurredAt":"2026-12-01T10:15:00Z"}`}</pre>
            <p>Use the same postback key as creator codes. Report in the campaign&apos;s currency, and only purchases within the campaign&apos;s window (1, 7 or 28 days after the tap) count. Send <code className="rounded bg-ink-100 px-1">&quot;event&quot;:&quot;refund&quot;</code> with the same order reference to take it back. Repeats are ignored, so retries are safe.</p>
          </div>
        </Panel>
      </div>
    </>
  );
}
