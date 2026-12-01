import clsx from "clsx";
import { Award, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import type { MyAchievements } from "@/lib/x4-types";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Achievements" };

export default async function AchievementsPage() {
  await requireMe("/me/achievements");
  if (!(await getFlags()).achievements) notFound();
  const a = await serverApi<MyAchievements>("/me/achievements");
  const r = a.reputation;
  const pct = r.next ? Math.min(100, Math.round((r.points / r.next.at) * 100)) : 100;
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Award className="size-7 text-volt-400" aria-hidden /><Tr>{"Achievements"}</Tr></h1>
      <p className="mt-2 flex items-start gap-2 text-ink-300"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-ink-400" aria-hidden />{a.note}</p>

      <section aria-labelledby="rep" className="mt-6 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="rep" className="text-sm font-semibold text-ink-400 uppercase"><Tr>{"Reputation"}</Tr></h2>
        <p className="mt-1 font-display text-3xl font-bold">{r.level} <span className="text-lg font-semibold text-ink-300">· {r.points}{" "}<Tr>{"points"}</Tr></span></p>
        {r.next && (
          <>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={r.next.at} aria-valuenow={r.points} aria-label={`Progress to ${r.next.label}`}><div className="h-full rounded-full bg-volt-400" style={{ width: `${pct}%` }} /></div>
            <p className="mt-2 text-sm text-ink-400">{r.next.at - r.points}{" "}<Tr>{"points to"}</Tr>{" "}{r.next.label}<Tr>{". Points come only from active achievements."}</Tr></p>
          </>
        )}
      </section>

      <section aria-labelledby="earned" className="mt-8">
        <h2 id="earned" className="font-display text-xl font-semibold"><Tr>{"Earned"}</Tr></h2>
        {a.achievements.length === 0 ? <p className="mt-2 text-ink-300"><Tr>{"None yet — see what you can earn below."}</Tr></p> : (
          <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {a.achievements.map((x) => (
              <li key={x.id} className={clsx("rounded-2xl p-4 ring-1", x.state === "active" ? "bg-volt-400/[0.06] ring-volt-400/25" : "bg-white/[0.02] ring-white/10")}>
                <p className="flex items-center justify-between gap-2 font-semibold"><Tr>{String(x.label ?? "")}</Tr><span className="text-xs font-semibold text-ink-400">{x.points}{" "}<Tr>{"pts"}</Tr></span></p>
                <p className="mt-1 text-sm text-ink-300">{x.criterion}</p>
                <p className="mt-2 text-xs text-ink-400">
                  {x.state === "revoked" ? <span className="text-danger-500"><Tr>{"Removed by VYBE:"}</Tr>{" "}{x.revokeReason}</span>
                    : x.state === "expired" ? <><Tr>{"Expired"}</Tr>{" "}<LocalTime iso={x.expiresAt!} style="date" />{" "}<Tr>{"— earn it again to restore it"}</Tr></>
                      : <><Tr>{"Earned"}</Tr>{" "}<LocalTime iso={x.awardedAt} style="date" />{x.expiresAt && <>{" "}<Tr>{"· renews while you keep it up (until"}</Tr>{" "}<LocalTime iso={x.expiresAt} style="date" />)</>}</>}
                </p>
                {x.state === "revoked" && <Link href={`/support?new=account&achievement=${x.id}&title=${encodeURIComponent(x.label)}`} className="mt-2 inline-block text-xs font-semibold text-ink-200 underline"><Tr>{"Appeal this decision"}</Tr></Link>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="avail" className="mt-8">
        <h2 id="avail" className="font-display text-xl font-semibold"><Tr>{"Still to earn"}</Tr></h2>
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {a.available.map((x) => (
            <li key={x.code} className="rounded-2xl bg-white/[0.02] p-4 ring-1 ring-white/10">
              <p className="flex items-center justify-between gap-2 font-semibold text-ink-200"><span className="flex items-center gap-2"><Lock className="size-4 text-ink-400" aria-hidden /><Tr>{String(x.label ?? "")}</Tr></span><span className="text-xs text-ink-400">{x.points}{" "}<Tr>{"pts"}</Tr></span></p>
              <p className="mt-1 text-sm text-ink-400">{x.criterion}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
