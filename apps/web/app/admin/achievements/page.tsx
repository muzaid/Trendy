import { ACHIEVEMENT_CODES, ACHIEVEMENTS } from "@vybe/domain";
import clsx from "clsx";
import Link from "next/link";
import { staffApi } from "@/lib/server";
import { AchievementList, type AdminAchievement } from "./list";

export const metadata = { title: "Achievements" };

export default async function AdminAchievementsPage({ searchParams }: { searchParams: Promise<{ state?: string; code?: string }> }) {
  const sp = await searchParams;
  const state = sp.state === "revoked" || sp.state === "all" ? sp.state : "active";
  const code = sp.code && (ACHIEVEMENT_CODES as string[]).includes(sp.code) ? sp.code : "";
  const r = await staffApi<{ data: AdminAchievement[] }>(`/admin/achievements?state=${state}${code ? `&code=${code}` : ""}`);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Achievements</h1>
      <p className="mt-2 max-w-3xl text-ink-600">Achievements are awarded automatically from recorded activity. Revoke one only when its evidence was fraudulent or wrong — the holder sees your reason and can appeal through Support. Revoked achievements aren&apos;t re-awarded automatically.</p>
      <nav className="mt-6 flex flex-wrap gap-1" aria-label="Filter">
        {(["active", "revoked", "all"] as const).map((k) => (
          <Link scroll={false} key={k} href={`?state=${k}${code ? `&code=${code}` : ""}`} aria-current={state === k ? "page" : undefined} className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold capitalize", state === k ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>{k}</Link>
        ))}
        <span className="mx-2 w-px bg-ink-200" aria-hidden />
        <Link href={`?state=${state}`} aria-current={!code ? "page" : undefined} className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", !code ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>All kinds</Link>
        {ACHIEVEMENT_CODES.map((c) => (
          <Link scroll={false} key={c} href={`?state=${state}&code=${c}`} aria-current={code === c ? "page" : undefined} className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", code === c ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-100")}>{ACHIEVEMENTS[c].label}</Link>
        ))}
      </nav>
      <AchievementList items={r.data} />
    </>
  );
}
