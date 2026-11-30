import clsx from "clsx";

/**
 * Original VYBE mark: a "V" formed by two rising waveform strokes inside a rounded square —
 * the pulse of a video meeting the upward line of a win.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden>
      <rect width="40" height="40" rx="11" fill="#C8FF3C" />
      <path d="M10 12.5 17.6 28a1.6 1.6 0 0 0 2.9 0L22 25" stroke="#080915" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path d="M24.5 19.5 30 11.5" stroke="#080915" strokeWidth="4" strokeLinecap="round" fill="none" />
      <circle cx="30.5" cy="27.5" r="2.6" fill="#080915" />
    </svg>
  );
}

export function Logo({ tone = "dark", className, withBusiness = true }: { tone?: "dark" | "light"; className?: string; withBusiness?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className={clsx("font-display text-[19px] font-extrabold tracking-tight", tone === "dark" ? "text-white" : "text-ink-950")}>
        VYBE
        {withBusiness && " "}
        {withBusiness && <span className={clsx("ms-0.5 text-[11px] font-bold tracking-[0.2em] uppercase", tone === "dark" ? "text-volt-400" : "text-ink-500")}>Business</span>}
      </span>
    </span>
  );
}
