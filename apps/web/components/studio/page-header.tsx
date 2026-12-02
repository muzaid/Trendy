import type { ReactNode } from "react";
import { Tr } from "@/components/i18n/tr";

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="text-sm font-semibold text-ink-500"><Tr>{eyebrow}</Tr></p>}
        <h1 className="mt-1 font-display text-3xl font-bold text-ink-950"><Tr>{title}</Tr></h1>
        {description && <p className="mt-2 max-w-2xl text-ink-500"><Tr>{description}</Tr></p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl bg-white p-6 shadow-card ring-1 ring-ink-100 ${className}`}>
      {(title || action) && (
        <div className="mb-5 flex items-center justify-between gap-4">
          {title && <h2 className="font-display text-lg font-semibold text-ink-950"><Tr>{title}</Tr></h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PermissionDenied({ what }: { what: string }) {
  return (
    <div className="rounded-3xl border border-dashed border-ink-200 bg-white/70 px-6 py-14 text-center">
      <p className="font-display text-lg font-semibold text-ink-900"><Tr>{"You don't have access to"}</Tr>{" "}<Tr>{what}</Tr></p>
      <p className="mt-1.5 text-sm text-ink-500"><Tr>{"Ask an owner or admin of this business to update your role."}</Tr></p>
    </div>
  );
}
