import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { OpsQueue, type OpsCase, type FrozenBiz } from "./queue";

export const metadata = { title: "Prize fulfilment" };

const VIEWS = [{ key: "disputes", label: "Disputes" }, { key: "overdue", label: "Overdue" }, { key: "frozen", label: "Frozen sponsors" }] as const;

export default async function AdminFulfillmentPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const view = VIEWS.some((v) => v.key === sp.view) ? sp.view! : "disputes";
  const data = await staffApi<{ counts: Record<string, number>; cases: OpsCase[]; businesses: FrozenBiz[] }>(`/admin/fulfillment?view=${view}`);
  if (!data) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Prize fulfilment</h1>
      <p className="mt-2 max-w-2xl text-ink-500">Disputes stay open until reviewed here — a sponsor&apos;s own report can&apos;t close them. Overdue sponsors are frozen automatically by policy; lifting a freeze is audited.</p>
      <nav className="mt-6 flex gap-1.5" aria-label="Queue">
        {VIEWS.map((v) => (
          <Link scroll={false} key={v.key} href={`/admin/fulfillment?view=${v.key}`} aria-current={view === v.key ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", view === v.key ? "bg-ink-950 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50")}>
            {v.label} <span className="tabular-nums opacity-70">{data.counts[v.key] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <OpsQueue view={view as "disputes" | "overdue" | "frozen"} cases={data.cases} businesses={data.businesses} />
    </>
  );
}
