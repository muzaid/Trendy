/**
 * Ranked horizontal bars (meter-list form): one hue, largest first, name + value as text tokens,
 * 8px thin bars with rounded data-ends. Values are also listed as text, so nothing is hover-gated.
 */
export function BarList({ items, color = "#2a78d6", format = (n: number) => n.toLocaleString("en"), label }: {
  items: { key: string; name: string; value: number; hint?: string }[];
  color?: string;
  format?: (n: number) => string;
  label: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-3" aria-label={label}>
      {items.map((i) => (
        <li key={i.key}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-ink-800"><bdi>{i.name}</bdi></span>
            <span className="shrink-0 font-semibold text-ink-950 tabular-nums">{format(i.value)}{i.hint && <span className="ms-1.5 font-normal text-ink-400">{i.hint}</span>}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-[#eef3fb]">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (i.value / max) * 100)}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
