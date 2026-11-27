import clsx from "clsx";
import { initials } from "@/lib/format";

const palette = [
  "from-volt-400 to-volt-600 text-ink-950",
  "from-gold-300 to-gold-500 text-ink-950",
  "from-[#8b7bff] to-[#5b4bdb] text-white",
  "from-[#5ee7d3] to-[#1aa08e] text-ink-950",
  "from-[#ff9a8b] to-[#e5566b] text-white",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({ name, src, size = 40, square, className }: { name: string; src?: string | null; size?: number; square?: boolean; className?: string }) {
  const style = { width: size, height: size, fontSize: Math.max(11, size * 0.38) };
  const shape = square ? "rounded-[28%]" : "rounded-full";
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" style={style} className={clsx(shape, "object-cover", className)} />;
  }
  return (
    <span
      aria-hidden
      style={style}
      className={clsx("inline-grid shrink-0 place-items-center bg-gradient-to-br font-display font-bold", shape, palette[hash(name) % palette.length], className)}
    >
      {initials(name)}
    </span>
  );
}
