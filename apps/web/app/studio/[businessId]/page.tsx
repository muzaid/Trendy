import { ROLE_LABELS } from "@vybe/domain";
import { ArrowUpRight, CheckCircle2, Circle, Clapperboard, CreditCard, Gift, Megaphone, Package, Trophy, Upload, Users } from "lucide-react";
import Link from "next/link";
import { Panel, PageHeader } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { auditLabel } from "@/lib/format";
import { LocalTime } from "@/components/ui/local-time";
import { serverApi } from "@/lib/server";
import type { Analytics, AuditEntry } from "@/lib/types";
import { Sparkline } from "@/components/charts/line-chart";
import { compact } from "@/lib/format";
import { loadWorkspace } from "@/lib/workspace";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { fill } from "@/lib/i18n";

export default async function Overview({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const b = ws.business;
  const can = (p: string) => ws.membership.permissions.includes(p as never);
  const [activity, analytics] = await Promise.all([
    can("audit.view") ? serverApi<{ data: AuditEntry[] }>(`/businesses/${businessId}/audit-logs?limit=6`).then((r) => r.data) : Promise.resolve(null),
    can("analytics.view") ? serverApi<Analytics>(`/businesses/${businessId}/analytics?days=7`) : Promise.resolve(null),
  ]);

  const checklist = [
    { done: !!b.logoUrl, label: "Add a logo", href: "/profile" },
    { done: !!b.coverUrl, label: "Add a cover image", href: "/profile" },
    { done: !!b.description && b.description.length >= 40, label: "Write an About section (40+ characters)", href: "/profile" },
    { done: !!b.websiteUrl, label: "Link your website", href: "/profile" },
    { done: ws.teamSize > 1, label: "Invite a teammate", href: "/team" },
    { done: b.verificationStatus === "verified", label: b.verificationStatus === "pending" ? "Get verified (request under review)" : "Get verified (unlocks ads)", href: "/ads" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;
  const pct = Math.round((doneCount / checklist.length) * 100);

  return (
    <>
      <PageHeader
        eyebrow={`${tr(ROLE_LABELS[ws.membership.role] ?? "")} · ${tr(b.category?.name ?? "Business")}`}
        title={fill(tr("Good to see you — {name}"), { name: b.name })}
        actions={<>{can("content.publish") && b.status === "active" && <ButtonLink href={`/create?business=${businessId}`} size="sm" icon={<Upload className="size-4" aria-hidden />}><Tr>{"Upload video"}</Tr></ButtonLink>}<ButtonLink href={`/studio/${businessId}/content`} variant="outline-light" size="sm" icon={<Clapperboard className="size-4" aria-hidden />}><Tr>{"Content"}</Tr></ButtonLink><ButtonLink href={`/b/${b.slug}`} variant="outline-light" size="sm" icon={<ArrowUpRight className="size-4" aria-hidden />}><Tr>{"Public profile"}</Tr></ButtonLink></>}
      />

      {analytics && (
        <section aria-labelledby="wk" className="mb-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="wk" className="text-sm font-semibold text-ink-500"><Tr>{"Last 7 days"}</Tr></h2>
            <Link href={`/studio/${businessId}/analytics`} className="text-sm font-semibold text-ink-600 hover:text-ink-900"><Tr>{"Full analytics →"}</Tr></Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {([
              ["Video views", analytics.totals.views, analytics.deltas.views, analytics.series.map((d) => d.views)],
              ["Profile views", analytics.totals.profileViews, analytics.deltas.profileViews, analytics.series.map((d) => d.profileViews)],
              ["Product views", analytics.totals.productViews, analytics.deltas.productViews, analytics.series.map((d) => d.productViews)],
              ["Checkout clicks", analytics.totals.outboundClicks, analytics.deltas.outboundClicks, analytics.series.map((d) => d.outboundClicks)],
            ] as const).map(([label, value, delta, spark]) => (
              <div key={label} className="flex items-end justify-between gap-3 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-100">
                <div>
                  <p className="text-sm text-ink-500"><Tr>{label}</Tr></p>
                  <p className="mt-1 text-2xl font-semibold text-ink-950">{compact(value)}</p>
                  <p className={delta == null ? "text-xs text-ink-400" : delta >= 0 ? "text-xs font-semibold text-[#006300]" : "text-xs font-semibold text-danger-500"}>
                    <Tr>{delta == null ? "No prior data" : `${delta >= 0 ? "+" : ""}${delta}% vs prior 7 days`}</Tr>
                  </p>
                </div>
                <Sparkline values={[...spark]} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={tr("Launch checklist")} action={<span className="text-sm font-semibold text-ink-500">{doneCount}/{checklist.length}{" "}<Tr>{"complete"}</Tr></span>}>
          <div className="h-2 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={tr("Profile completeness")}>
            <div className="h-full rounded-full bg-ink-900 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <ul className="mt-5 grid grid-cols-1 gap-1 sm:grid-cols-2">
            {checklist.map((c) => {
              const row = (
                <>
                  {c.done ? <CheckCircle2 className="size-5 shrink-0 text-success-500" aria-hidden /> : <Circle className="size-5 shrink-0 text-ink-300" aria-hidden />}
                  <span className={c.done ? "text-ink-400 line-through" : "text-ink-800"}><Tr>{String(c.label ?? "")}</Tr></span>
                  <span className="sr-only"><Tr>{c.done ? "(done)" : "(to do)"}</Tr></span>
                </>
              );
              return (
                <li key={c.label}>
                  {c.href && !c.done ? (
                    <Link href={`/studio/${businessId}${c.href}`} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-ink-50">{row}</Link>
                  ) : (
                    <div className="flex items-center gap-3 px-3 py-2.5 text-sm">{row}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel>
          <div className="flex items-center gap-4">
            <Avatar name={b.name} src={b.logoUrl} size={56} square />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-semibold">{b.name}</p>
              <p className="truncate text-sm text-ink-500"><Tr>{"vybe.business/b/"}</Tr>{b.slug}</p>
            </div>
          </div>
          <div className="mt-4"><VerificationBadge status={b.verificationStatus} /></div>
          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-ink-100 pt-5">
            <div><dt className="text-xs text-ink-500"><Tr>{"Team members"}</Tr></dt><dd className="font-display text-2xl font-bold">{ws.teamSize}</dd></div>
            <div><dt className="text-xs text-ink-500"><Tr>{"Your permissions"}</Tr></dt><dd className="font-display text-2xl font-bold">{ws.membership.permissions.length}</dd></div>
          </dl>
          <ButtonLink href={`/studio/${businessId}/team`} variant="outline-light" size="sm" className="mt-5 w-full" icon={<Users className="size-4" aria-hidden />}><Tr>{"Manage team"}</Tr></ButtonLink>
        </Panel>

        <Panel className="lg:col-span-2" title={tr("Recent activity")} action={activity && <Link href={`/studio/${businessId}/activity`} className="text-sm font-semibold text-ink-600 hover:text-ink-900"><Tr>{"View all"}</Tr></Link>}>
          {activity === null ? (
            <p className="text-sm text-ink-500"><Tr>{"Your role doesn't include the activity log."}</Tr></p>
          ) : activity.length === 0 ? (
            <p className="text-sm text-ink-500"><Tr>{"No activity yet."}</Tr></p>
          ) : (
            <ul className="space-y-4">
              {activity.map((a) => (
                <li key={a.id} className="flex items-start gap-3 text-sm">
                  <Avatar name={a.actor?.displayName ?? "System"} size={32} />
                  <p className="flex-1 text-ink-700"><span className="font-semibold text-ink-900"><Tr>{a.actor?.displayName ?? "System"}</Tr></span> <Tr>{auditLabel(a.action)}</Tr></p>
                  <LocalTime iso={a.createdAt} style="relative" className="shrink-0 text-xs text-ink-400" />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={tr("Coming next")}>
          <ul className="space-y-4 text-sm">
            {[
              [Users, "Creator collaborations & affiliate offers", "X3"],
              [Trophy, "New competition formats & challenge chains", "X4"],
              [CreditCard, "Booking deposits & charging ad spend", "Needs provider"],
              [Package, "Mobile app & push notifications", "In progress"],
            ].map(([Icon, label, m]) => {
              const I = Icon as typeof Trophy;
              return (
                <li key={label as string} className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink-50 text-ink-600"><I className="size-4" aria-hidden /></span>
                  <span className="flex-1 text-ink-700"><Tr>{label as string}</Tr></span>
                  <span className="rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold text-ink-500"><Tr>{m as string}</Tr></span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
    </>
  );
}
