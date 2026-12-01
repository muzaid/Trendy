import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { ModerationQueue, type QueueItem } from "./queue";

export const metadata = { title: "Moderation" };

export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = sp.status === "closed" ? "closed" : "open";
  const r = await staffApi<{ data: QueueItem[]; counts: { open: number; appeals: number; verification: number } }>(`/admin/moderation?status=${status}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Moderation queue</h1>
      <p className="mt-2 max-w-2xl text-ink-500">Reports and automated flags, grouped by item and ordered by risk. Every decision is recorded, explained to the person affected, and can be appealed to a different reviewer.</p>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {(["open", "closed"] as const).map((s) => (
          <Link scroll={false} key={s} href={`/admin/moderation?status=${s}`} aria-current={status === s ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", status === s ? "bg-ink-950 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50")}>
            {s === "open" ? `Open (${r.counts.open})` : "Recently decided"}
          </Link>
        ))}
        <span className="ms-auto text-sm text-ink-500">
          <Link href="/admin/appeals" className="font-semibold underline">{r.counts.appeals} appeals</Link> · <Link href="/admin/verification" className="font-semibold underline">{r.counts.verification} verification requests</Link>
        </span>
      </div>
      <ModerationQueue items={r.data} closed={status === "closed"} />
    </>
  );
}
