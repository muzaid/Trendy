"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Tr } from "@/components/i18n/tr";

/**
 * Single-axis line chart following the VYBE dataviz spec:
 * 2px lines, ~10% area wash on the primary series, hairline grid, crosshair that snaps to the
 * nearest day, one tooltip listing every series (value first), keyboard-navigable,
 * selective direct label on the primary series' last point.
 */
export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  /** Primary series gets the area wash, end-dot and direct label. */
  primary?: boolean;
}

const PAD = { top: 16, right: 56, bottom: 28, left: 48 };

function niceTicks(max: number, count = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

const compactTick = (n: number, maxTick: number) =>
  maxTick >= 10_000 ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n) : n.toLocaleString("en");

export function LineChart({
  labels, series, height = 260, format = (n) => n.toLocaleString("en"), formatLabel = (l) => l, ariaLabel,
}: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  format?: (n: number) => string;
  formatLabel?: (l: string) => string;
  ariaLabel: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = useMemo(() => niceTicks(max), [max]);
  const top = ticks.at(-1)!;
  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const xLabelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 90))));

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const rect = (e.target as SVGRectElement).getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); setHover((h) => Math.min(n - 1, (h ?? -1) + 1)); }
    if (e.key === "ArrowLeft") { e.preventDefault(); setHover((h) => Math.max(0, (h ?? n) - 1)); }
    if (e.key === "Escape") setHover(null);
  }

  const primary = series.find((s) => s.primary) ?? series[0];
  const last = n - 1;
  const tipLeft = hover !== null ? Math.min(Math.max(x(hover) + 12, 8), width - 188) : 0;

  return (
    <div ref={wrap} className="relative w-full select-none">
      <svg
        width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}
        className="block overflow-visible rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-900"
      >
        <defs>
          <linearGradient id={`wash-${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={primary?.color} stopOpacity="0.14" />
            <stop offset="100%" stopColor={primary?.color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {/* grid & y axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#c3c2b7" : "#ececf2"} strokeWidth={1} />
            <text x={PAD.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-400 text-[11px] tabular-nums">{compactTick(t, top)}</text>
          </g>
        ))}
        {/* x labels */}
        {labels.map((l, i) => (i % xLabelEvery === 0 || i === last) && (i === last || last - i >= xLabelEvery / 2) ? (
          <text key={l} x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"} className="fill-ink-400 text-[11px]">{formatLabel(l)}</text>
        ) : null)}
        {/* area wash for the primary series */}
        {primary && n > 1 && (
          <path d={`${path(primary.values)}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#wash-${gid})`} />
        )}
        {/* lines: context first, primary on top */}
        {[...series].sort((a, b) => Number(!!a.primary) - Number(!!b.primary)).map((s) => (
          <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {/* end dot + direct label on primary */}
        {primary && (
          <>
            <circle cx={x(last)} cy={y(primary.values[last] ?? 0)} r={4} fill={primary.color} stroke="#ffffff" strokeWidth={2} />
            <text x={x(last) + 10} y={y(primary.values[last] ?? 0)} dy="0.32em" className="fill-ink-800 text-[12px] font-semibold">{format(primary.values[last] ?? 0)}</text>
          </>
        )}
        {/* crosshair */}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="#898781" strokeWidth={1} />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r={4} fill={s.color} stroke="#ffffff" strokeWidth={2} />
            ))}
          </g>
        )}
        <rect
          x={PAD.left} y={PAD.top} width={Math.max(1, innerW)} height={innerH} fill="transparent"
          onPointerMove={onMove} onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <div role="status" className="pointer-events-none absolute top-2 z-10 w-44 rounded-xl bg-ink-950 px-3 py-2.5 text-white shadow-pop" style={{ left: tipLeft }}>
          <p className="text-[11px] text-ink-300">{formatLabel(labels[hover]!)}</p>
          <ul className="mt-1.5 space-y-1">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
                <span className="text-[13px] font-semibold tabular-nums">{format(s.values[hover] ?? 0)}</span>
                <span className="truncate text-[11px] text-ink-300"><Tr>{String(s.label ?? "")}</Tr></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 12+ point sparkline: de-emphasis line with the current (last) point in the accent. */
export function Sparkline({ values, color = "#2a78d6", width = 112, height = 32 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const x = (i: number) => 2 + (i / (values.length - 1)) * (width - 6);
  const y = (v: number) => height - 3 - (v / max) * (height - 6);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <path d={d} fill="none" stroke="#a1a7c3" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r={3} fill={color} stroke="#ffffff" strokeWidth={1.5} />
    </svg>
  );
}
