import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "gold" | "outline-light";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap select-none transition-all duration-200 ease-[var(--ease-out-expo)] disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]";

const variants: Record<Variant, string> = {
  primary: "bg-volt-400 text-ink-950 hover:bg-volt-300 hover:shadow-glow",
  secondary: "bg-ink-800 text-ink-50 ring-1 ring-white/10 hover:bg-ink-700",
  ghost: "text-current hover:bg-current/[0.08]",
  danger: "bg-danger-600 text-white hover:brightness-110",
  gold: "bg-gold-400 text-ink-950 hover:bg-gold-300",
  "outline-light": "bg-white text-ink-900 ring-1 ring-ink-200 hover:ring-ink-300 hover:bg-ink-50",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-[13px]",
  md: "h-10 px-5 text-sm",
  lg: "h-12 px-7 text-[15px]",
};

interface Common {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  className?: string;
}

export function Button({
  variant = "primary", size = "md", icon, loading, className, children, disabled, ...rest
}: Common & ComponentProps<"button"> & { loading?: boolean }) {
  return (
    <button
      className={clsx(base, variants[variant], sizes[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = "primary", size = "md", icon, className, children, ...rest }: Common & ComponentProps<typeof Link>) {
  return (
    <Link className={clsx(base, variants[variant], sizes[size], className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
