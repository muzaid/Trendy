"use client";

import { useEffect, useState } from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Live countdown. Renders a stable server string first to avoid hydration mismatches. */
export function Countdown({ to, prefix = "", compact = false, onDone = "Ended" }: { to: string; prefix?: string; compact?: boolean; onDone?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const target = new Date(to).getTime();
  if (now === null) return <span suppressHydrationWarning>{prefix}{new Date(to).toLocaleDateString("en", { month: "short", day: "numeric" })}</span>;
  if (target <= now) return <span>{onDone}</span>;
  const p = parts(target - now);
  if (compact) {
    const text = p.d > 0 ? `${p.d}d ${p.h}h` : p.h > 0 ? `${p.h}h ${p.m}m` : `${p.m}m ${p.s}s`;
    return <span className="tabular-nums">{prefix}{text}</span>;
  }
  return (
    <span className="inline-flex gap-2 tabular-nums" role="timer" aria-label={`${prefix}${p.d} days ${p.h} hours ${p.m} minutes`}>
      {[["d", p.d], ["h", p.h], ["m", p.m], ["s", p.s]].map(([u, v]) => (
        <span key={u as string} className="flex min-w-12 flex-col items-center rounded-xl bg-white/[0.06] px-2 py-1.5 ring-1 ring-white/10">
          <span className="font-display text-xl font-bold">{String(v).padStart(2, "0")}</span>
          <span className="text-[10px] font-semibold text-ink-400 uppercase">{u}</span>
        </span>
      ))}
    </span>
  );
}
