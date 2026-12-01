import { formatMoney, FULFILLMENT_LABELS, ordinal } from "@vybe/domain";
import clsx from "clsx";
import { Gift, ShieldCheck, Trophy } from "lucide-react";
import type { PublicPrize, PublicReward } from "@/lib/competition-types";

export function prizeHeading(p: Pick<PublicPrize, "kind" | "rank" | "awardName">) {
  return p.kind === "rank" ? `${ordinal(p.rank ?? 0)} place` : p.awardName ?? "Award";
}

/** Assurance label — precise about who checked what. */
export function AssuranceTag({ level, tone = "dark" }: { level: "verified" | "declared"; tone?: "dark" | "light" }) {
  return level === "verified" ? (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tone === "dark" ? "bg-success-500/15 text-success-500" : "bg-success-50 text-success-500")} title="VYBE reviewed evidence (invoice, inventory or funding) for this prize before launch.">
      <ShieldCheck className="size-3.5" aria-hidden />Verified by VYBE
    </span>
  ) : (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tone === "dark" ? "bg-white/10 text-ink-200" : "bg-ink-100 text-ink-600")} title="The sponsor confirmed they hold this prize. Lower-value prizes are not independently checked.">
      Declared by sponsor
    </span>
  );
}

export function PrizeCard({ p, currency, highlight }: { p: PublicPrize; currency: string; highlight?: boolean }) {
  return (
    <div className={clsx("flex gap-4 rounded-2xl p-4 ring-1", highlight ? "bg-gold-400/10 ring-gold-500/30" : "bg-white/[0.03] ring-white/10")}>
      <span className={clsx("grid size-12 shrink-0 place-items-center rounded-xl font-display text-sm font-extrabold", p.kind === "rank" ? "bg-gold-400 text-ink-950" : "bg-white/10 text-gold-300")}>
        {p.kind === "rank" ? ordinal(p.rank ?? 0) : <Trophy className="size-5" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ink-400">{prizeHeading(p)}</p>
        <p className="font-semibold text-white">{p.title}{p.quantity > 1 ? ` ×${p.quantity}` : ""}</p>
        {p.description && <p className="mt-0.5 text-sm text-ink-300">{p.description}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
          <span>≈ {formatMoney(p.valueMinor, currency)}</span>
          <span>{FULFILLMENT_LABELS[p.fulfillmentMethod as keyof typeof FULFILLMENT_LABELS] ?? p.fulfillmentMethod} · within {p.deliveryDays} days</span>
          <span>Claim within {p.claimWindowDays} days</span>
          <AssuranceTag level={p.assurance} />
        </p>
      </div>
    </div>
  );
}

export function RewardCard({ r, currency }: { r: PublicReward; currency: string }) {
  return (
    <div className="rounded-2xl bg-volt-400 p-5 text-ink-950">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-ink-950 text-volt-400"><Gift className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <p className="text-xs font-bold tracking-wide uppercase">Every eligible finisher gets</p>
          <p className="font-display text-xl font-bold">{r.title}</p>
          {r.description && <p className="mt-0.5 text-sm text-ink-800">{r.description}</p>}
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-2 border-t border-ink-950/15 pt-4 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><dt className="font-semibold">How to qualify</dt><dd className="text-ink-800">{r.completionCriteria}</dd></div>
        <div><dt className="font-semibold">Limited to</dt><dd className="text-ink-800">First {r.cap.toLocaleString("en")} qualifying entrants, one per person</dd></div>
        <div><dt className="font-semibold">Delivery</dt><dd className="text-ink-800">{FULFILLMENT_LABELS[r.fulfillmentMethod as keyof typeof FULFILLMENT_LABELS] ?? r.fulfillmentMethod} within {r.deliveryDays} days · redeem within {r.redeemWithinDays} days</dd></div>
        <div><dt className="font-semibold">Value</dt><dd className="text-ink-800">≈ {formatMoney(r.unitValueMinor, currency)} each</dd></div>
        <div><dt className="font-semibold">Assurance</dt><dd className="text-ink-800">{r.assurance === "verified" ? "Funding/stock verified by VYBE" : "Declared by sponsor"}</dd></div>
      </dl>
      {r.terms && <p className="mt-3 text-xs text-ink-800">{r.terms}</p>}
    </div>
  );
}
