import { formatMoney, FULFILLMENT_LABELS, ordinal } from "@vybe/domain";
import clsx from "clsx";
import { Gift, ShieldCheck, Trophy } from "lucide-react";
import type { PublicPrize, PublicReward } from "@/lib/competition-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { getFormatLocale } from "@/lib/i18n/server";

export function prizeHeading(p: Pick<PublicPrize, "kind" | "rank" | "awardName">) {
  return p.kind === "rank" ? `${ordinal(p.rank ?? 0)} place` : p.awardName ?? "Award";
}

/** Assurance label — precise about who checked what. */
export async function AssuranceTag({ level, tone = "dark" }: { level: "verified" | "declared"; tone?: "dark" | "light" }) {
  const tr = await getTr();
  return level === "verified" ? (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tone === "dark" ? "bg-success-500/15 text-success-500" : "bg-success-50 text-success-500")} title={tr("VYBE reviewed evidence (invoice, inventory or funding) for this prize before launch.")}>
      <ShieldCheck className="size-3.5" aria-hidden /><Tr>{"Verified by VYBE"}</Tr></span>
  ) : (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tone === "dark" ? "bg-white/10 text-ink-200" : "bg-ink-100 text-ink-600")} title={tr("The sponsor confirmed they hold this prize. Lower-value prizes are not independently checked.")}><Tr>{"Declared by sponsor"}</Tr></span>
  );
}

export function PrizeCard({ p, currency, highlight }: { p: PublicPrize; currency: string; highlight?: boolean }) {
  return (
    <div className={clsx("flex gap-4 rounded-2xl p-4 ring-1", highlight ? "bg-gold-400/10 ring-gold-500/30" : "bg-white/[0.03] ring-white/10")}>
      <span className={clsx("grid size-12 shrink-0 place-items-center rounded-xl font-display text-sm font-extrabold", p.kind === "rank" ? "bg-gold-400 text-ink-950" : "bg-white/10 text-gold-300")}>
        {p.kind === "rank" ? <Tr>{ordinal(p.rank ?? 0)}</Tr> : <Trophy className="size-5" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ink-400"><Tr>{prizeHeading(p)}</Tr></p>
        <p className="font-semibold text-white"><bdi><Tr>{String(p.title ?? "")}</Tr></bdi>{p.quantity > 1 ? ` ×${p.quantity}` : ""}</p>
        {p.description && <p className="mt-0.5 text-sm text-ink-300"><bdi>{p.description}</bdi></p>}
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
          <span>≈ {formatMoney(p.valueMinor, currency)}</span>
          <span><Tr>{FULFILLMENT_LABELS[p.fulfillmentMethod as keyof typeof FULFILLMENT_LABELS] ?? p.fulfillmentMethod}</Tr>{" "}<Tr>{"· within"}</Tr>{" "}{p.deliveryDays}{" "}<Tr>{"days"}</Tr></span>
          <span><Tr>{"Claim within"}</Tr>{" "}{p.claimWindowDays}{" "}<Tr>{"days"}</Tr></span>
          <AssuranceTag level={p.assurance} />
        </p>
      </div>
    </div>
  );
}

export async function RewardCard({ r, currency }: { r: PublicReward; currency: string }) {
  const loc = await getFormatLocale();
  return (
    <div className="rounded-2xl bg-volt-400 p-5 text-ink-950">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-ink-950 text-volt-400"><Gift className="size-5" aria-hidden /></span>
        <div className="min-w-0">
          <p className="text-xs font-bold tracking-wide uppercase"><Tr>{"Every eligible finisher gets"}</Tr></p>
          <p className="font-display text-xl font-bold"><bdi><Tr>{String(r.title ?? "")}</Tr></bdi></p>
          {r.description && <p className="mt-0.5 text-sm text-ink-800"><bdi>{r.description}</bdi></p>}
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-2 border-t border-ink-950/15 pt-4 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><dt className="font-semibold"><Tr>{"How to qualify"}</Tr></dt><dd className="text-ink-800"><bdi>{r.completionCriteria}</bdi></dd></div>
        <div><dt className="font-semibold"><Tr>{"Limited to"}</Tr></dt><dd className="text-ink-800"><Tr>{"First"}</Tr>{" "}{r.cap.toLocaleString(loc)}{" "}<Tr>{"qualifying entrants, one per person"}</Tr></dd></div>
        <div><dt className="font-semibold"><Tr>{"Delivery"}</Tr></dt><dd className="text-ink-800"><Tr>{FULFILLMENT_LABELS[r.fulfillmentMethod as keyof typeof FULFILLMENT_LABELS] ?? r.fulfillmentMethod}</Tr>{" "}<Tr>{"within"}</Tr>{" "}{r.deliveryDays}{" "}<Tr>{"days · redeem within"}</Tr>{" "}{r.redeemWithinDays}{" "}<Tr>{"days"}</Tr></dd></div>
        <div><dt className="font-semibold"><Tr>{"Value"}</Tr></dt><dd className="text-ink-800">≈ {formatMoney(r.unitValueMinor, currency)}{" "}<Tr>{"each"}</Tr></dd></div>
        <div><dt className="font-semibold"><Tr>{"Assurance"}</Tr></dt><dd className="text-ink-800"><Tr>{r.assurance === "verified" ? "Funding/stock verified by VYBE" : "Declared by sponsor"}</Tr></dd></div>
      </dl>
      {r.terms && <p className="mt-3 text-xs text-ink-800"><bdi>{r.terms}</bdi></p>}
    </div>
  );
}
