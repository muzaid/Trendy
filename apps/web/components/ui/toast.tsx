"use client";

import clsx from "clsx";
import { CheckCircle2, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useTr } from "@/components/i18n/provider";

interface Toast { id: number; kind: "success" | "error"; message: string }
const Ctx = createContext<(kind: Toast["kind"], message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const tr = useTr();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  const push = useCallback((kind: Toast["kind"], message: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, kind, message }]);
    setTimeout(() => dismiss(id), 5000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              "pointer-events-auto flex w-full max-w-md animate-rise items-center gap-3 rounded-2xl bg-ink-900 px-4 py-3 text-sm text-ink-50 shadow-pop ring-1 ring-white/10",
            )}
          >
            {t.kind === "success" ? <CheckCircle2 className="size-5 shrink-0 text-volt-400" aria-hidden /> : <XCircle className="size-5 shrink-0 text-danger-500" aria-hidden />}
            <p className="flex-1">{t.message}</p>
            <button onClick={() => dismiss(t.id)} className="rounded-full p-1 text-ink-300 hover:bg-white/10 hover:text-white" aria-label={tr("Dismiss notification")}>
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
