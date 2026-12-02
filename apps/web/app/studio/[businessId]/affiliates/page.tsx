import { formatMoney } from "@vybe/domain";
import { notFound } from "next/navigation";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { ProductDto } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import { pct, type OfferDto } from "@/lib/x3-types";
import { LinkDecision, OfferForm, OfferStatus, PostbackKey } from "./tools";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Affiliates" };

interface Link { id: string; code: string; status: string; clicks: number; sales: number; owed: number; held: number; currency: string | null; handle: string; name: string; offerId: string; createdAt: string }

export default async function AffiliatesPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).affiliates) notFound();
  const header = <PageHeader title={tr("Affiliates")} description="Creators share codes for your products and earn a commission on sales they bring. Your site reports sales to VYBE with a signed postback." />;
  if (!ws.membership.permissions.includes("campaigns.manage")) return <>{header}<PermissionDenied what="affiliates" /></>;
  const [r, catalog] = await Promise.all([
    serverApi<{ offers: OfferDto[]; links: Link[]; postbackKey: { lastFour: string; createdAt: string } | null; canManageKey: boolean }>(`/businesses/${businessId}/affiliates`),
    serverApi<{ data: ProductDto[] }>(`/businesses/${businessId}/catalog?status=active`),
  ]);
  const offerTitle = new Map(r.offers.map((o) => [o.id, o]));
  return (
    <>
      {header}
      <Alert kind="info" className="mb-6"><Tr>{"Commission is recorded when your site reports a sale, held for your returns window, then confirmed. Payouts don't run through VYBE yet — you pay creators directly."}</Tr></Alert>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Panel title={tr("Offers")}>
          {r.offers.length === 0 ? <p className="text-sm text-ink-600"><Tr>{"No offers yet."}</Tr></p> : (
            <ul className="divide-y divide-ink-100 text-sm">
              {r.offers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="min-w-0 flex-1"><span className="block font-semibold text-ink-950"><Tr>{String(o.title ?? "")}</Tr></span><span className="text-xs text-ink-600">{pct(o.commissionBps)} · {o.attributionDays}<Tr>{"-day window ·"}</Tr>{" "}{o.holdDays}<Tr>{"-day hold ·"}</Tr>{" "}<Tr>{o.productIds.length ? `${o.productIds.length} product${o.productIds.length > 1 ? "s" : ""}` : "whole catalog"}</Tr> · <Tr>{o.autoApprove ? "auto-approve" : "you approve"}</Tr></span></span>
                  <OfferStatus offer={o} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-ink-100 pt-4"><OfferForm businessId={businessId} products={catalog.data.filter((p) => p.kind !== "service")} /></div>
        </Panel>
        <div className="space-y-6">
          <Panel title={tr("Creators & codes")}>
            {r.links.length === 0 ? <EmptyState title={tr("No creators yet")}><Tr>{"Creators find your offers in their creator hub."}</Tr></EmptyState> : (
              <ul className="divide-y divide-ink-100 text-sm">
                {r.links.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                    <span className="min-w-0 flex-1"><span className="font-semibold text-ink-950">{l.name}</span> <span className="text-ink-600">@{l.handle} · <span className="font-mono">{l.code}</span> · {offerTitle.get(l.offerId)?.title}</span></span>
                    <span className="text-xs text-ink-600">{l.clicks}{" "}<Tr>{"clicks ·"}</Tr>{" "}{l.sales}{" "}<Tr>{"sales"}</Tr>{l.owed && l.currency ? ` · ${formatMoney(l.owed, l.currency)} owed` : ""}{l.held ? ` · ${l.held} held for review` : ""}</span>
                    {l.status === "pending" ? <LinkDecision id={l.id} /> : <span className="text-xs font-semibold text-ink-700">{l.status}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={tr("Report sales from your site")}>
            <PostbackKey businessId={businessId} current={r.postbackKey} canManage={r.canManageKey} />
            <div className="mt-4 space-y-2 text-sm text-ink-700">
              <p><Tr>{"When someone buys through a creator's link, your checkout URL receives"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">vybe_aff</code>{" "}<Tr>{"(the code) and"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">vybe_click</code>{" "}<Tr>{"(click time). Save them with the order, then send:"}</Tr></p>
              <pre tabIndex={0} aria-label={tr("Example postback request")} className="overflow-x-auto rounded-2xl bg-ink-950 p-4 text-xs text-ink-100">{`POST /api/v1/affiliate/postback
Content-Type: application/json
X-Vybe-Business: ${businessId}
X-Vybe-Signature: hex(HMAC-SHA256(secret, raw body))

{"code":"ARJUNMOV-7K2Q","orderRef":"NW-100231",
 "event":"purchase","amountMinor":24900,"currency":"USD",
 "clickedAt":"2026-12-01T10:15:00Z"}`}</pre>
              <p><Tr>{"Send"}</Tr>{" "}<code className="rounded bg-ink-100 px-1">&quot;event&quot;:&quot;refund&quot;</code>{" "}<Tr>{"with the same order reference to reverse commission. Repeats are ignored, so it's safe to retry."}</Tr></p>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
