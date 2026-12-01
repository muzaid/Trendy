import clsx from "clsx";
import { BadgeCheck, Clock3, ShieldAlert, ShieldQuestion } from "lucide-react";
import type { ReactNode } from "react";
import { Tr } from "@/components/i18n/tr";

type BadgeTone = "neutral" | "volt" | "gold" | "success" | "warning" | "danger" | "info" | "dark";
const tones: Record<BadgeTone, string> = {
  neutral: "bg-ink-100 text-ink-700",
  volt: "bg-volt-400 text-ink-950",
  gold: "bg-gold-400/15 text-gold-700 ring-1 ring-gold-500/30",
  success: "bg-success-500/10 text-success-500 ring-1 ring-success-500/25",
  warning: "bg-warning-500/10 text-warning-500 ring-1 ring-warning-500/25",
  danger: "bg-danger-500/10 text-danger-500 ring-1 ring-danger-500/25",
  info: "bg-info-500/10 text-info-500 ring-1 ring-info-500/25",
  dark: "bg-white/10 text-ink-100 ring-1 ring-white/10",
};

export function Badge({ tone = "neutral", icon, children, className }: { tone?: BadgeTone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

/** Business verification indicator. "Verified" means identity checked — not a platform endorsement. */
export function VerificationBadge({ status, compact }: { status: "unverified" | "pending" | "verified" | "rejected"; compact?: boolean }) {
  if (status === "verified") {
    return compact ? (
      <span className="inline-flex shrink-0"><BadgeCheck className="size-[1.1em] fill-volt-400 text-ink-950" aria-hidden /><span className="sr-only"><Tr>{"Verified business"}</Tr></span></span>
    ) : (
      <Badge tone="success" icon={<BadgeCheck className="size-3.5" aria-hidden />}><Tr>{"Verified business"}</Tr></Badge>
    );
  }
  if (compact) return null;
  if (status === "pending") return <Badge tone="warning" icon={<Clock3 className="size-3.5" aria-hidden />}><Tr>{"Verification pending"}</Tr></Badge>;
  if (status === "rejected") return <Badge tone="danger" icon={<ShieldAlert className="size-3.5" aria-hidden />}><Tr>{"Verification declined"}</Tr></Badge>;
  return <Badge tone="neutral" icon={<ShieldQuestion className="size-3.5" aria-hidden />}><Tr>{"Not verified"}</Tr></Badge>;
}

export function MilestoneBadge({ milestone }: { milestone: string }) {
  return <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-ink-500 uppercase">{milestone}</span>;
}
