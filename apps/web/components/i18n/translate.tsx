"use client";

import type { TranslatableSource } from "@vybe/domain";
import clsx from "clsx";
import { Languages } from "lucide-react";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useFlag, useLocale, useT, useTr } from "./provider";

interface Translation { id: string; text: string; label: string; original: string }

/**
 * "See translation" for user content. Offered when the reader's interface language isn't English.
 * The original is never replaced: the translation shows below a label saying it's machine-made (or a dev mock).
 */
export function TranslateToggle({ sourceType, sourceId, tone = "dark", className }: { sourceType: TranslatableSource; sourceId: string; tone?: "dark" | "light"; className?: string }) {
  const t = useT();
  const tr = useTr();
  const locale = useLocale();
  const enabled = useFlag("content_translation");
  const toast = useToast();
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "shown"; tr: Translation } | { kind: "hidden"; tr: Translation } | { kind: "unavailable" }>({ kind: "idle" });
  if (!enabled || locale === "en") return null;
  const muted = tone === "dark" ? "text-white/70 hover:text-white" : "text-ink-500 hover:text-ink-900";

  async function load() {
    if (state.kind === "hidden") return setState({ kind: "shown", tr: state.tr });
    setState({ kind: "loading" });
    try {
      const r = await api<{ translation: Translation | null }>("/translations", { method: "POST", body: { sourceType, sourceId, target: locale } });
      setState(r.translation ? { kind: "shown", tr: r.translation } : { kind: "unavailable" });
    } catch (e) {
      toast("error", e instanceof ApiError ? tr(e.message) : t("common.error"));
      setState({ kind: "idle" });
    }
  }
  async function report(id: string) {
    try {
      await api(`/translations/${id}/report`, { method: "POST", body: { reason: "inaccurate" } });
      toast("success", t("translate.reported"));
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : t("common.error"));
    }
  }

  return (
    <div className={clsx("text-[13px]", className)}>
      {state.kind === "shown" ? (
        <div className={clsx("mt-1 rounded-lg p-2", tone === "dark" ? "bg-black/30" : "bg-ink-50")}>
          <p className={clsx("text-[11px] font-semibold", tone === "dark" ? "text-gold-300" : "text-warning-500")}>{tr(state.tr.label)}</p>
          <p dir="auto" className={clsx("whitespace-pre-line", tone === "dark" ? "text-white" : "text-ink-900")}>{state.tr.text}</p>
          <span className="mt-1 flex gap-3">
            <button type="button" onClick={() => setState({ kind: "hidden", tr: state.tr })} className={clsx("underline", muted)}>{t("translate.original")}</button>
            <button type="button" onClick={() => report(state.tr.id)} className={clsx("underline", muted)}>{t("translate.report")}</button>
          </span>
        </div>
      ) : state.kind === "unavailable" ? (
        <p className={muted}>{t("translate.unavailable")}</p>
      ) : (
        <button type="button" onClick={load} disabled={state.kind === "loading"} className={clsx("inline-flex items-center gap-1 font-semibold", muted)}>
          <Languages className="size-3.5" aria-hidden />{state.kind === "loading" ? t("common.loading") : t("translate.see")}
        </button>
      )}
    </div>
  );
}
