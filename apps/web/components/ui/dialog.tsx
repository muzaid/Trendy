"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useTr } from "@/components/i18n/provider";
import { Tr } from "@/components/i18n/tr";

/**
 * Accessible modal built on the native <dialog> element (focus trap, Esc to close, inert background).
 * `variant="sheet"` slides up from the bottom on small screens and docks to the right on desktop.
 * `variant="drawer"` is a full-height side menu on the reading-start edge: left in English, right in Arabic, Hebrew and Urdu.
 */
export function Dialog({
  open, onClose, title, children, variant = "center", tone = "dark", className,
}: { open: boolean; onClose: () => void; title: string; children: ReactNode; variant?: "center" | "sheet" | "drawer"; tone?: "dark" | "light"; className?: string }) {
  const tr = useTr();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-label={title}
      className={clsx(
        "m-0 max-h-none max-w-none overflow-hidden p-0 backdrop:bg-ink-950/70 backdrop:backdrop-blur-sm",
        tone === "dark" ? "theme-dark bg-ink-900 text-ink-50 ring-1 ring-white/10" : "bg-white text-ink-900",
        variant === "sheet"
          ? "fixed inset-x-0 top-auto bottom-0 h-[78dvh] w-full rounded-t-3xl md:inset-y-0 md:end-0 md:start-auto md:h-dvh md:w-[420px] md:rounded-none md:rounded-s-3xl"
          : variant === "drawer"
            ? "drawer fixed inset-y-0 start-0 end-auto h-dvh w-[min(86vw,340px)] rounded-e-3xl"
            : "fixed inset-0 m-auto h-fit max-h-[90dvh] w-[min(92vw,440px)] rounded-3xl",
        className,
      )}
    >
      {open && (
        <div className="flex h-full max-h-[inherit] flex-col">
          <div className={clsx("flex items-center justify-between border-b px-5 py-4", tone === "dark" ? "border-white/10" : "border-ink-100")}>
            <h2 className="font-display text-lg font-semibold"><Tr>{title}</Tr></h2>
            <button onClick={onClose} className="rounded-full p-1.5 opacity-70 hover:bg-current/10 hover:opacity-100" aria-label={tr("Close")}>
              <X className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </div>
      )}
    </dialog>
  );
}
