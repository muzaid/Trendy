import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { AdReviewQueue, type AdItem } from "./queue";

export const metadata = { title: "Ads review" };

export default async function AdsReviewPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = sp.status === "active" || sp.status === "rejected" ? sp.status : "in_review";
  const r = await staffApi<{ data: AdItem[] }>(`/admin/ads?status=${status}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Ads review</h1>
      <p className="mt-2 max-w-2xl text-ink-500">Every campaign is reviewed before delivery. Only verified businesses outside restricted categories can advertise, ads never target under-18s, and every ad appears in the public <Link href="/ads/library" className="underline">ad library</Link>.</p>
      <nav className="mt-6 flex gap-1.5" aria-label="Ad status">
        {([["in_review", "Waiting"], ["active", "Delivering"], ["rejected", "Rejected"]] as const).map(([s, l]) => (
          <Link scroll={false} key={s} href={`/admin/ads?status=${s}`} aria-current={status === s ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", status === s ? "bg-ink-950 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50")}>{l}</Link>
        ))}
      </nav>
      <AdReviewQueue items={r.data} reviewable={status === "in_review"} />
    </>
  );
}
