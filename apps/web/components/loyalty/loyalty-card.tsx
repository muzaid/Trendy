"use client";

import { Gift, Heart } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { LoyaltyRewardDto } from "@/lib/x2-types";

export interface PublicLoyalty {
  program: { name: string; pointsPerVisit: number; pointsPerBooking: number; birthdayPoints: number; inactivityExpiryDays: number | null; tiers: { name: string; minLifetimePoints: number }[]; terms: string };
  rewards: LoyaltyRewardDto[];
  viewer: { memberCode: string; points: number; tier: { current: string | null; next: { name: string; pointsNeeded: number } | null }; birthdayOptIn: boolean } | null;
}

/** Join a business's program, see your code and balance, and redeem rewards (codes are shown to staff once). */
export function LoyaltyCard({ businessId, data, signedIn, isTeam }: { businessId: string; data: PublicLoyalty; signedIn: boolean; isTeam: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const toast = useToast();
  const [accept, setAccept] = useState(false);
  const [birthday, setBirthday] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; reward: string; expiresAt: string } | null>(null);
  const key = useRef<Record<string, string>>({});
  const p = data.program;
  const v = data.viewer;

  async function join() {
    if (!signedIn) { router.push(`/login?next=${encodeURIComponent(path)}`); return; }
    setBusy("join");
    try { await api(`/businesses/${businessId}/loyalty/join`, { method: "POST", body: { acceptTerms: true, birthdayOptIn: birthday } }); toast("success", `You joined ${p.name}`); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't join"); }
    finally { setBusy(null); }
  }
  async function redeem(r: LoyaltyRewardDto) {
    if (!window.confirm(`Use ${r.costPoints} points for “${r.title}”? You'll get a code to show at the business.`)) return;
    key.current[r.id] ??= typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${r.id}`;
    setBusy(r.id);
    try {
      const out = await api<{ redemption: { code: string; reward: string; expiresAt: string } }>(`/businesses/${businessId}/loyalty/redeem`, { method: "POST", body: { rewardId: r.id, requestKey: key.current[r.id] } });
      setCode(out.redemption); delete key.current[r.id]; router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't redeem"); }
    finally { setBusy(null); }
  }

  return (
    <section id="loyalty" aria-labelledby="loyalty-title" className="rounded-3xl bg-gradient-to-br from-gold-400/15 to-white/[0.02] p-6 ring-1 ring-gold-400/30">
      <h2 id="loyalty-title" className="flex items-center gap-2 font-display text-lg font-semibold"><Heart className="size-5 text-gold-400" aria-hidden />{p.name}</h2>
      <p className="mt-1 text-sm text-ink-200">
        Earn {p.pointsPerVisit} points per visit{p.pointsPerBooking ? ` and ${p.pointsPerBooking} per completed booking` : ""}{p.birthdayPoints ? `, plus ${p.birthdayPoints} on your birthday` : ""}.
        {p.inactivityExpiryDays ? ` Points expire after ${p.inactivityExpiryDays} days without activity.` : ""} Points have no cash value.
      </p>
      {v ? (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-ink-950/60 p-4 ring-1 ring-white/10">
            <p className="text-xs text-ink-300">Your points</p>
            <p className="font-display text-4xl font-bold text-white">{v.points}</p>
            {v.tier.current && <p className="text-sm font-semibold text-gold-300">{v.tier.current} member</p>}
            {v.tier.next && <p className="text-xs text-ink-300">{v.tier.next.pointsNeeded} more lifetime points to {v.tier.next.name}</p>}
          </div>
          <div className="rounded-2xl bg-white p-4 text-ink-950">
            <p className="text-xs text-ink-600">Show this code at the counter</p>
            <p className="mt-1 font-mono text-2xl font-bold tracking-wider" aria-label={`Member code ${v.memberCode.split("").join(" ")}`}>{v.memberCode}</p>
          </div>
        </div>
      ) : isTeam ? (
        <p className="mt-4 text-sm text-ink-300">You&apos;re on this business&apos;s team, so you can&apos;t join its program.</p>
      ) : (
        <div className="mt-4 space-y-3">
          <details className="rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10"><summary className="cursor-pointer font-semibold">Program terms</summary><p className="mt-2 whitespace-pre-line text-ink-200">{p.terms}</p></details>
          <Checkbox label="I accept the program terms" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          {p.birthdayPoints > 0 && <Checkbox label="Give me birthday points (uses the birth date on my account; the business doesn't see it)" checked={birthday} onChange={(e) => setBirthday(e.target.checked)} />}
          <Button variant="gold" loading={busy === "join"} disabled={signedIn && !accept} onClick={join}>{signedIn ? "Join for free" : "Log in to join"}</Button>
        </div>
      )}
      {code && (
        <div className="mt-4 rounded-2xl bg-white p-4 text-ink-950" role="status">
          <p className="text-sm font-semibold">{code.reward}: show this code once</p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-wider">{code.code}</p>
          <p className="text-xs text-ink-600">Valid until {new Date(code.expiresAt).toLocaleDateString()}. It&apos;s also saved in <Link href="/me/loyalty" className="underline">your loyalty cards</Link>.</p>
        </div>
      )}
      {data.rewards.length > 0 && (
        <ul className="mt-5 space-y-2">
          {data.rewards.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10">
              <Gift className="size-5 shrink-0 text-gold-400" aria-hidden />
              <span className="min-w-0 flex-1 text-sm"><span className="font-semibold text-white">{r.title}</span>{r.minTier && <span className="text-ink-300"> · {r.minTier}+ members</span>}{r.description && <span className="block text-ink-300">{r.description}</span>}</span>
              <span className="text-sm font-semibold text-white">{r.costPoints} pts</span>
              {v && <Button size="sm" variant="secondary" loading={busy === r.id} disabled={v.points < r.costPoints} onClick={() => redeem(r)}>Redeem</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
