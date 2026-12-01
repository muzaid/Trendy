import clsx from "clsx";
import { Heart } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewForm } from "@/components/reviews/review-form";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags, getT } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Loyalty cards" };

interface Card {
  business: { id: string; name: string; slug: string; logoUrl: string | null }; program: { name: string; status: string; inactivityExpiryDays: number | null };
  memberCode: string; points: number; tier: { current: string | null; next: { name: string; pointsNeeded: number } | null };
  history: { id: string; amount: number; kind: string; memo: string | null; at: string }[];
  redemptions: { id: string; reward: string; code: string; status: string; expiresAt: string; usedAt: string | null }[];
}

const KIND: Record<string, string> = { visit: "Visit", purchase: "Purchase", goodwill: "Thank-you", booking: "Booking", birthday: "Birthday", redeem: "Reward", expire: "Expired" };

export default async function MyLoyalty() {
  const tr = await getTr();
  await requireMe("/me/loyalty");
  const flags = await getFlags();
  if (!flags.loyalty) notFound();
  const t = await getT();
  const [{ data }, reviewable] = await Promise.all([
    serverApi<{ data: Card[] }>("/me/loyalty"),
    flags.reviews ? serverApi<{ data: { basisType: string; basisId: string }[] }>("/me/reviewable") : Promise.resolve({ data: [] }),
  ]);
  const canReview = new Set(reviewable.data.filter((x) => x.basisType === "loyalty_redemption").map((x) => x.basisId));
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold">{t("nav.loyalty")}</h1>
      <p className="mt-2 text-ink-300"><Tr>{"Programs you've joined. Show your member code at the counter to earn points."}</Tr></p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-6" icon={<Heart className="size-6" aria-hidden />} title={tr("No loyalty cards yet")}><Tr>{"Businesses with a loyalty program show it on their profile under About."}</Tr></EmptyState>
      ) : (
        <div className="mt-6 space-y-6">
          {data.map((c) => (
            <section key={c.business.id} className="rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10" aria-labelledby={`card-${c.business.id}`}>
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={c.business.name} src={c.business.logoUrl} size={40} square />
                <div className="min-w-0 flex-1">
                  <h2 id={`card-${c.business.id}`} className="font-display text-lg font-semibold"><bdi>{c.program.name}</bdi></h2>
                  <p className="text-sm text-ink-300"><Link href={`/b/${c.business.slug}?tab=about#loyalty`} className="underline-offset-2 hover:underline"><bdi>{c.business.name}</bdi></Link><Tr>{c.program.status !== "active" && " · paused"}</Tr></p>
                </div>
                <div className="text-end">
                  <p className="font-display text-3xl font-bold">{c.points}<span className="text-base text-ink-300">{" "}<Tr>{"pts"}</Tr></span></p>
                  {c.tier.current && <p className="text-sm font-semibold text-gold-300">{c.tier.current}</p>}
                </div>
              </div>
              <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-ink-950"><span className="text-xs text-ink-600"><Tr>{"Member code"}</Tr></span><span className="block font-mono text-xl font-bold tracking-wider">{c.memberCode}</span></p>
              {c.redemptions.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold"><Tr>{"Reward codes"}</Tr></h3>
                  <ul className="mt-2 space-y-2 text-sm">
                    {c.redemptions.map((r) => (
                      <li key={r.id} className="rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10">
                        <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">{r.reward}</span><span className="font-mono">{r.code}</span>
                          <span className={clsx("rounded-full px-2 py-0.5 text-xs font-semibold", r.status === "issued" ? "bg-volt-400 text-ink-950" : "bg-white/10 text-ink-200")}><Tr>{r.status === "issued" ? "Ready to use" : r.status === "used" ? "Used" : r.status === "expired" ? "Expired" : r.status}</Tr></span></p>
                        <p className="text-xs text-ink-400">{r.status === "used" && r.usedAt ? <><Tr>{"Used"}</Tr>{" "}<LocalTime iso={r.usedAt} style="date" /></> : <><Tr>{"Valid until"}</Tr>{" "}<LocalTime iso={r.expiresAt} style="date" /></>}</p>
                        {canReview.has(r.id) && <div className="mt-3"><ReviewForm basisType="loyalty_redemption" basisId={r.id} businessName={c.business.name} /></div>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-semibold"><Tr>{"Points history"}</Tr></summary>
                <ul className="mt-2 divide-y divide-white/10">
                  {c.history.map((h) => (
                    <li key={h.id} className="flex items-center justify-between py-2">
                      <span>{KIND[h.kind] ?? h.kind}{h.memo ? ` · ${h.memo}` : ""} <span className="text-xs text-ink-400">· <LocalTime iso={h.at} style="date" /></span></span>
                      <span className={clsx("font-semibold", h.amount > 0 ? "text-volt-400" : "text-ink-300")}>{h.amount > 0 ? "+" : ""}{h.amount}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
