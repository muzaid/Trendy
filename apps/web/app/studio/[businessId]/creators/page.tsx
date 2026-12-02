import { formatMoney, getCountry } from "@vybe/domain";
import clsx from "clsx";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CollabView } from "@/components/creators/collab-view";
import { PageHeader, Panel, PermissionDenied } from "@/components/studio/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import type { Category } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import type { ApplicationDto, BriefDto, CollabDto } from "@/lib/x3-types";
import { ApplicationActions, BriefForm, InviteForm } from "./tools";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Creators" };

export default async function StudioCreators({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ view?: string; brief?: string; collab?: string }> }) {
  const loc = await getFormatLocale();
  const tr = await getTr();
  const { businessId } = await params;
  const sp = await searchParams;
  const ws = await loadWorkspace(businessId);
  if (!(await getFlags()).creators) notFound();
  const header = <PageHeader title={tr("Creators")} description="Publish sponsorship briefs, review applications, and run collaborations with clear fees, deliverables and usage rights." />;
  if (!ws.membership.permissions.includes("campaigns.manage")) return <>{header}<PermissionDenied what="creator collaborations" /></>;
  const view = sp.collab ? "collab" : sp.brief ? "brief" : sp.view === "collaborations" ? "collaborations" : sp.view === "invite" ? "invite" : "briefs";
  const [briefs, collabs, cats] = await Promise.all([
    serverApi<{ data: BriefDto[] }>(`/businesses/${businessId}/briefs`),
    serverApi<{ data: CollabDto[] }>(`/businesses/${businessId}/collaborations`),
    serverApi<{ data: Category[] }>("/categories"),
  ]);
  const apps = sp.brief ? await serverApi<{ brief: BriefDto; data: ApplicationDto[] }>(`/briefs/${sp.brief}/applications`).catch(() => null) : null;
  const collab = sp.collab ? collabs.data.find((c) => c.id === sp.collab) ?? null : null;
  const tabs = [["briefs", "Briefs"], ["collaborations", `${tr("Collaborations")} (${collabs.data.length})`], ["invite", "Invite a creator"]] as const;

  return (
    <>
      {header}
      <Alert kind="info" className="mb-4"><Tr>{"Fees are recorded here for you and the creator, but payments don't run through VYBE yet — you pay creators directly. Creators must mark sponsored videos as “Paid partnership”; VYBE checks this before you can approve."}</Tr></Alert>
      <nav className="mb-4 flex flex-wrap gap-1" aria-label={tr("Creators")}>
        {tabs.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?view=${k}`} aria-current={view === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}><Tr>{label}</Tr></Link>
        ))}
        <Link href="/creators" className="ms-auto rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink-600 hover:bg-ink-100"><Tr>{"Browse creators"}</Tr></Link>
      </nav>

      {view === "briefs" && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_420px]">
          <Panel title={tr("Your briefs")}>
            {briefs.data.length === 0 ? <EmptyState title={tr("No briefs yet")}><Tr>{"Publish one and creators in your chosen countries can apply."}</Tr></EmptyState> : (
              <ul className="divide-y divide-ink-100">
                {briefs.data.map((b) => (
                  <li key={b.id}><Link href={`?brief=${b.id}`} className="flex items-center gap-3 py-3 hover:bg-ink-50">
                    <span className="min-w-0 flex-1"><span className="block font-semibold text-ink-950"><Tr>{String(b.title ?? "")}</Tr></span><span className="text-xs text-ink-600">{formatMoney(b.feeMinMinor, b.currency)}–{formatMoney(b.feeMaxMinor, b.currency)}{" "}<Tr>{"· apply by"}</Tr>{" "}{new Date(b.applyBy).toLocaleDateString(loc, { day: "numeric", month: "short" })} · {b.status}</span></span>
                    <span className="text-sm font-semibold text-ink-800">{b.applications}{" "}<Tr>{"application"}</Tr>{b.applications === 1 ? "" : "s"}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={tr("New brief")}><BriefForm businessId={businessId} categories={cats.data.filter((c) => !c.restricted)} country={ws.business.country} /></Panel>
        </div>
      )}

      {view === "brief" && apps && (
        <Panel title={`Applications · ${apps.brief.title}`}>
          {apps.data.length === 0 ? <p className="text-sm text-ink-600"><Tr>{"No applications yet."}</Tr></p> : (
            <ul className="divide-y divide-ink-100">
              {apps.data.map((a) => (
                <li key={a.id} className="py-4 text-sm">
                  <p className="font-semibold text-ink-950"><Link href={`/creators/${a.creator!.handle}`} target="_blank" className="underline-offset-2 hover:underline">{a.creator!.displayName}</Link> <span className="font-normal text-ink-600">@{a.creator!.handle}{" "}<Tr>{"· asks"}</Tr>{" "}{formatMoney(a.proposedFeeMinor, apps.brief.currency)} · {a.status}</span></p>
                  {a.creator!.headline && <p className="text-ink-600">{a.creator!.headline}</p>}
                  {a.creator!.stats && <p className="text-xs text-ink-600">{a.creator!.stats.views90d.toLocaleString("en")}{" "}<Tr>{"views in 90 days (shared by the creator)"}</Tr></p>}
                  <p className="mt-2 rounded-xl bg-ink-50 p-3 text-ink-800">{a.pitch}</p>
                  {["submitted", "shortlisted"].includes(a.status) && <ApplicationActions application={a} brief={apps.brief} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {view === "collaborations" && (
        <Panel>
          {collabs.data.length === 0 ? <EmptyState title={tr("No collaborations yet")}><Tr>{"Accept an application or invite a creator directly."}</Tr></EmptyState> : (
            <ul className="divide-y divide-ink-100">
              {collabs.data.map((c) => (
                <li key={c.id}><Link href={`?collab=${c.id}`} className="flex items-center gap-3 py-3 hover:bg-ink-50">
                  <span className="min-w-0 flex-1"><span className="block font-semibold text-ink-950"><Tr>{String(c.title ?? "")}</Tr></span><span className="text-xs text-ink-600">@{c.creator.handle} · {formatMoney(c.feeMinor, c.currency)}{" "}<Tr>{"· due"}</Tr>{" "}{new Date(c.dueAt).toLocaleDateString(loc, { day: "numeric", month: "short" })}</span></span>
                  <span className="text-xs font-semibold text-ink-800">{c.statusLabel}<Tr>{c.deliverables.some((d) => d.status === "submitted") && " · work to review"}</Tr></span>
                </Link></li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {view === "collab" && collab && <div className="max-w-3xl"><CollabView c={collab} tone="light" /></div>}
      {view === "invite" && <Panel title={tr("Invite a creator")}><InviteForm businessId={businessId} currency={getCountry(ws.business.country)?.currency ?? "USD"} /></Panel>}
    </>
  );
}
