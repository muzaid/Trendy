import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { AppealQueue, type AppealItem } from "./queue";

export const metadata = { title: "Appeals" };

export default async function AppealsAdminPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = sp.status === "upheld" || sp.status === "overturned" ? sp.status : "open";
  const r = await staffApi<{ data: AppealItem[] }>(`/admin/appeals?status=${status}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Appeals</h1>
      <p className="mt-2 max-w-2xl text-ink-500">Each appeal is reviewed by someone other than the moderator who made the decision. Overturning reverses the action and removes the violation.</p>
      <nav className="mt-6 flex gap-1.5" aria-label="Appeal status">
        {(["open", "upheld", "overturned"] as const).map((s) => (
          <Link scroll={false} key={s} href={`/admin/appeals?status=${s}`} aria-current={status === s ? "page" : undefined}
            className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize", status === s ? "bg-ink-950 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50")}>{s}</Link>
        ))}
      </nav>
      <AppealQueue items={r.data} />
    </>
  );
}
