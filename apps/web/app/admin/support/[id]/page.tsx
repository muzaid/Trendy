import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CaseThread } from "@/components/support/case-thread";
import { getMe, serverApi, ServerApiError } from "@/lib/server";
import type { SupportCaseDetail } from "@/lib/support-types";
import { AssignButton } from "./assign";

export const metadata = { title: "Support case" };

export default async function AdminCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let c: SupportCaseDetail & { assignedTo?: string | null };
  try {
    c = (await serverApi<{ case: SupportCaseDetail }>(`/support/cases/${id}`)).case;
  } catch (e) {
    if (e instanceof ServerApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
  const me = await getMe();
  if (c.viewerSide !== "staff") {
    // A staff member who opened the case (or works for the business) sees it from that side; staff tools would be a conflict of interest.
    return <p className="text-ink-700">You&apos;re a party to this case, so it can&apos;t be handled from the staff console. <Link href={`/support/${id}`} className="underline">Open it as a customer</Link>.</p>;
  }
  return (
    <div className="max-w-3xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link href="/admin/support" className="inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft className="size-4" aria-hidden />Support queue</Link>
        <AssignButton caseId={id} />
      </div>
      {c.business && <p className="mb-3 text-sm text-ink-600">Business: <Link href={`/b/${c.business.slug}`} className="underline">{c.business.name}</Link>{c.link && <> · linked {c.link.type.replace("_", " ")}</>}</p>}
      <CaseThread c={c} tone="light" staffTools />
      <p className="mt-6 text-xs text-ink-500">Signed in as {me?.profile.displayName}. Staff actions on this case are recorded in the audit log.</p>
    </div>
  );
}
