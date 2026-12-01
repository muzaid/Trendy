import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { VerificationQueue, type VerificationRequest } from "./queue";

export const metadata = { title: "Business verification" };

const VIEWS = [["pending", "Waiting for review"], ["verified", "Approved"], ["rejected", "Not approved"]] as const;

export default async function VerificationPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: s } = await searchParams;
  const status = VIEWS.some(([k]) => k === s) ? s! : "pending";
  const r = await staffApi<{ data: VerificationRequest[]; reviewNote: string }>(`/admin/verification-requests?status=${status}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Business verification</h1>
      <p className="mt-2 max-w-3xl text-ink-600">
        Each level is a separate check. Approve only what the documents actually show — the badge text tells customers exactly what was checked.
        {" "}{r.reviewNote} You can&apos;t review a request from a business you belong to.
      </p>
      <nav className="mt-6 flex gap-1" aria-label="Filter">
        {VIEWS.map(([k, label]) => (
          <Link scroll={false} key={k} href={`?status=${k}`} aria-current={status === k ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", status === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>{label}</Link>
        ))}
      </nav>
      <VerificationQueue items={r.data} mode={status as "pending" | "verified" | "rejected"} />
    </>
  );
}
