import { formatMoney } from "@vybe/domain";
import { Wallet } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/feedback";
import { getFlags } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import type { EarningsDto } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export const metadata = { title: "Earnings" };

const BUCKET: Record<string, string> = { available: "Confirmed", pending: "Pending", held: "On hold" };

export default async function EarningsPage() {
  const loc = await getFormatLocale();
  const tr = await getTr();
  await requireMe("/me/earnings");
  if (!(await getFlags()).earnings) notFound();
  const e = await serverApi<EarningsDto>("/me/earnings");
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Wallet className="size-7 text-volt-400" aria-hidden /><Tr>{"Earnings"}</Tr></h1>
      <Alert kind="info" className="mt-4" title={tr("Payouts aren't available yet")}>{e.payouts.note}</Alert>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {e.categories.map((c) => (
          <section key={c.key} aria-labelledby={`cat-${c.key}`} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
            <h2 id={`cat-${c.key}`} className="font-semibold"><Tr>{String(c.label ?? "")}</Tr></h2>
            <p className="text-xs text-ink-400"><Tr>{c.help}</Tr></p>
            {c.totals.length === 0 ? <p className="mt-3 text-sm text-ink-300"><Tr>{"Nothing yet."}</Tr></p> : c.totals.map((t) => (
              <dl key={t.currency} className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-ink-400"><Tr>{"Confirmed"}</Tr></dt><dd className="font-display text-xl font-bold">{formatMoney(t.available, t.currency)}</dd></div>
                <div><dt className="text-ink-400"><Tr>{"Pending"}</Tr></dt><dd className="font-display text-xl font-bold text-ink-200">{formatMoney(t.pending, t.currency)}</dd></div>
                <div><dt className="text-ink-400"><Tr>{"On hold"}</Tr></dt><dd className="font-display text-xl font-bold text-ink-200">{formatMoney(t.held, t.currency)}</dd></div>
              </dl>
            ))}
          </section>
        ))}
      </div>
      <p className="mt-3 text-xs text-ink-400"><Tr>{"Pending: inside the returns window. On hold: being checked (for example, unusual order patterns). Disagree with an amount?"}</Tr>{" "}<Link href="/support?new=campaign" className="underline"><Tr>{"Open a case"}</Tr></Link>.</p>
      <section aria-labelledby="hist" className="mt-8 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="hist" className="font-semibold"><Tr>{"History"}</Tr></h2>
        {e.history.length === 0 ? <p className="mt-2 text-sm text-ink-300"><Tr>{"No earnings yet. Collaborations and affiliate codes are in your"}</Tr>{" "}<Link href="/me/creator" className="underline"><Tr>{"creator hub"}</Tr></Link>.</p> : (
          <ul className="mt-2 divide-y divide-white/10 text-sm">
            {e.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{h.memo ?? h.kind}{h.business && <span className="text-ink-400"> · {h.business}</span>} <span className="text-xs text-ink-400">· {BUCKET[h.bucket] ?? h.bucket} · {new Date(h.at).toLocaleDateString(loc, { day: "numeric", month: "short" })}</span></span>
                <span className={h.amount >= 0 ? "font-semibold text-volt-400" : "font-semibold text-ink-300"}>{h.amount >= 0 ? "+" : "−"}{formatMoney(Math.abs(h.amount), h.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
