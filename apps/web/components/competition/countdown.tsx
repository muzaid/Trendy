"use client";

import { useEffect, useState } from "react";
import { useFormatLocale } from "@/components/i18n/provider";

/** "2d", "2 ימ׳", "2 ي" — the unit in the interface language. */
const unit = (loc: string, n: number, u: "day" | "hour" | "minute" | "second") => new Intl.NumberFormat(loc, { style: "unit", unit: u, unitDisplay: "narrow" }).format(n);

const long = (loc: string, n: number, u: "day" | "hour" | "minute") => new Intl.NumberFormat(loc, { style: "unit", unit: u, unitDisplay: "long" }).format(n);

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Live countdown. Renders a stable server string first to avoid hydration mismatches. */
export function Countdown({ to, prefix = "", compact = false, onDone = "Ended" }: { to: string; prefix?: string; compact?: boolean; onDone?: string }) {
  const loc = useFormatLocale();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const target = new Date(to).getTime();
  if (now === null) return <span suppressHydrationWarning>{prefix}{new Date(to).toLocaleDateString(loc, { month: "short", day: "numeric" })}</span>;
  if (target <= now) return <span>{onDone}</span>;
  const p = parts(target - now);
  if (compact) {
    const text = p.d > 0 ? `${unit(loc, p.d, "day")} ${unit(loc, p.h, "hour")}` : p.h > 0 ? `${unit(loc, p.h, "hour")} ${unit(loc, p.m, "minute")}` : `${unit(loc, p.m, "minute")} ${unit(loc, p.s, "second")}`;
    return <span className="tabular-nums">{prefix}{text}</span>;
  }
  return (
    <span className="inline-flex gap-2 tabular-nums" role="timer" aria-label={`${prefix}${long(loc, p.d, "day")} ${long(loc, p.h, "hour")} ${long(loc, p.m, "minute")}`}>
      {([["day", p.d], ["hour", p.h], ["minute", p.m], ["second", p.s]] as const).map(([u, v]) => (
        <span key={u} className="flex min-w-12 flex-col items-center rounded-xl bg-white/[0.06] px-2 py-1.5 ring-1 ring-white/10">
          <span className="font-display text-xl font-bold">{String(v).padStart(2, "0")}</span>
          <span className="text-[10px] font-semibold text-ink-400 uppercase">{unit(loc, v, u).replace(/[ds.,‏‎]+/g, "")}</span>
        </span>
      ))}
    </span>
  );
}
