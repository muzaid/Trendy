import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Tr } from "@/components/i18n/tr";

type AlertKind = "info" | "success" | "warning" | "danger";
const alertStyles: Record<AlertKind, { box: string; icon: ReactNode }> = {
  info: { box: "bg-info-50 text-ink-800 ring-info-500/30", icon: <Info className="size-5 text-info-500" aria-hidden /> },
  success: { box: "bg-success-50 text-ink-800 ring-success-500/30", icon: <CheckCircle2 className="size-5 text-success-500" aria-hidden /> },
  warning: { box: "bg-warning-50 text-ink-800 ring-warning-500/30", icon: <AlertTriangle className="size-5 text-warning-500" aria-hidden /> },
  danger: { box: "bg-danger-50 text-ink-800 ring-danger-500/30", icon: <XCircle className="size-5 text-danger-500" aria-hidden /> },
};

export function Alert({ kind = "info", title, children, className }: { kind?: AlertKind; title?: string; children?: ReactNode; className?: string }) {
  const s = alertStyles[kind];
  return (
    <div role={kind === "danger" ? "alert" : "status"} className={clsx("flex gap-3 rounded-xl px-4 py-3 text-sm ring-1", s.box, className)}>
      <span className="mt-0.5 shrink-0">{s.icon}</span>
      <div className="space-y-0.5">
        {title && <p className="font-semibold"><Tr>{title}</Tr></p>}
        {children && <div className="text-ink-600"><Tr>{children}</Tr></div>}
      </div>
    </div>
  );
}

export function EmptyState({
  icon, title, children, action, tone = "light", className,
}: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; tone?: "light" | "dark"; className?: string }) {
  return (
    <div
      className={clsx(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-14 text-center",
        tone === "light" ? "border-ink-200 bg-white/60" : "border-white/10 bg-white/[0.02]",
        className,
      )}
    >
      {icon && (
        <div className={clsx("mb-4 grid size-12 place-items-center rounded-2xl", tone === "light" ? "bg-ink-100 text-ink-600" : "bg-white/5 text-volt-400")}>
          {icon}
        </div>
      )}
      <h3 className={clsx("font-display text-lg font-semibold", tone === "light" ? "text-ink-900" : "text-ink-50")}><Tr>{title}</Tr></h3>
      {children && <p className={clsx("mt-1.5 max-w-sm text-sm leading-relaxed", tone === "light" ? "text-ink-500" : "text-ink-300")}><Tr>{children}</Tr></p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("skeleton rounded-lg", className)} />;
}
