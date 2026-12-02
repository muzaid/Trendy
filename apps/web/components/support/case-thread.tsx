"use client";

import clsx from "clsx";
import { ArrowUpCircle, CheckCircle2, Clock, Lock, RotateCcw, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { SupportCaseDetail, SupportEvent } from "@/lib/support-types";
import { EvidencePicker, type Evidence } from "./evidence-picker";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const STATUS_TONE: Record<string, string> = {
  open: "bg-info-500/15 text-info-500", awaiting_business: "bg-warning-500/15 text-warning-500", awaiting_customer: "bg-volt-400 text-ink-950",
  escalated: "bg-danger-500/15 text-danger-500", resolved: "bg-success-500/10 text-success-500", closed: "bg-ink-500/15 text-ink-500",
};

export function StatusPill({ status, label }: { status: string; label: string }) {
  return <span className={clsx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_TONE[status] ?? "bg-ink-500/15")}><Tr>{label}</Tr></span>;
}

/**
 * One case: header, history and the actions this viewer may take (the API decides which; this only renders them).
 * Works on dark consumer pages and light Studio/admin pages.
 */
export function CaseThread({ c, tone = "dark", staffTools = false }: { c: SupportCaseDetail; tone?: "dark" | "light"; staffTools?: boolean }) {
  const tr = useTr();
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [resolution, setResolution] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const light = tone === "light";
  const can = (a: string) => c.actions.includes(a as never);

  async function run(key: string, path: string, payload: object, done?: string) {
    setBusy(key);
    try {
      await api(path, { method: "POST", body: payload });
      if (done) toast("success", done);
      setBody(""); setEvidence([]); setResolution(""); setNote("");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : t("common.error"));
    } finally {
      setBusy(null);
    }
  }
  const base = `/support/cases/${c.id}`;
  const field = light ? "bg-white text-ink-900 ring-ink-200 focus:ring-ink-900" : "bg-white/[0.04] text-white ring-white/10 focus:ring-volt-400";

  return (
    <div className="space-y-6">
      <div className={clsx("rounded-3xl p-5 ring-1", light ? "bg-white ring-ink-100" : "bg-white/[0.03] ring-white/10")}>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={clsx("font-mono font-semibold", light ? "text-ink-600" : "text-ink-300")}>{c.reference}</span>
          <span aria-hidden className={light ? "text-ink-300" : "text-ink-500"}>·</span>
          <span className={light ? "text-ink-600" : "text-ink-300"}>{c.categoryLabel}</span>
          <StatusPill status={c.status} label={c.statusLabel} />
        </div>
        <h1 className={clsx("mt-2 font-display text-2xl font-bold", light ? "text-ink-950" : "text-white")}>{c.subject}</h1>
        <p className={clsx("mt-2 text-sm", light ? "text-ink-600" : "text-ink-300")}>{c.responsibilityNote}</p>
        {c.respondBy && !["resolved", "closed", "awaiting_customer"].includes(c.status) && (
          <p className={clsx("mt-2 inline-flex items-center gap-1.5 text-sm", new Date(c.respondBy) < new Date() ? "text-danger-500" : light ? "text-ink-600" : "text-ink-300")}>
            <Clock className="size-4" aria-hidden />{t("support.respondBy")} <LocalTime iso={c.respondBy} />
          </p>
        )}
        {c.resolution && <Alert kind="success" className="mt-4" title={t("support.resolution")}>{c.resolution}</Alert>}
      </div>

      <ol className="space-y-3" aria-label={tr("Case history")}>
        {c.events.map((e) => <EventRow key={e.id} e={e} light={light} />)}
      </ol>

      {can("reply") && (
        <form onSubmit={(e) => { e.preventDefault(); void run("reply", `${base}/reply`, { body, evidenceAssetIds: evidence.map((x) => x.id) }); }}
          className={clsx("space-y-3 rounded-3xl p-4 ring-1", light ? "bg-white ring-ink-100" : "bg-white/[0.03] ring-white/10")}>
          <label className={clsx("text-sm font-semibold", light ? "text-ink-900" : "text-white")} htmlFor="case-reply">{t("support.reply")}</label>
          <textarea id="case-reply" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} placeholder={t("support.replyPlaceholder")}
            className={clsx("w-full rounded-2xl p-3 text-sm ring-1 focus:ring-2 focus:outline-none", field)} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <EvidencePicker value={evidence} onChange={setEvidence} tone={tone} />
            <Button type="submit" loading={busy === "reply"} disabled={!body.trim()}>{t("support.send")}</Button>
          </div>
        </form>
      )}

      {(can("escalate") || can("resolve") || can("reopen") || can("close")) && (
        <div className={clsx("space-y-4 rounded-3xl p-4 ring-1", light ? "bg-ink-50 ring-ink-100" : "bg-white/[0.02] ring-white/10")}>
          {can("escalate") && (
            <div>
              <p className={clsx("text-sm", light ? "text-ink-600" : "text-ink-300")}>{t("support.escalateHint")}</p>
              <Button variant={light ? "outline-light" : "secondary"} className="mt-2" icon={<ArrowUpCircle className="size-4" aria-hidden />} loading={busy === "escalate"}
                onClick={() => run("escalate", `${base}/escalate`, {}, t("support.escalate"))}>{t("support.escalate")}</Button>
            </div>
          )}
          {can("resolve") && (
            <div className="space-y-2">
              <label htmlFor="case-resolution" className={clsx("text-sm font-semibold", light ? "text-ink-900" : "text-white")}>{t("support.resolution")}</label>
              <textarea id="case-resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} rows={2} maxLength={2000}
                placeholder={tr("What was done, and what happens next")} className={clsx("w-full rounded-2xl p-3 text-sm ring-1 focus:ring-2 focus:outline-none", field)} />
              <Button icon={<CheckCircle2 className="size-4" aria-hidden />} loading={busy === "resolve"} disabled={resolution.trim().length < 10}
                onClick={() => run("resolve", `${base}/resolve`, { resolution }, t("support.resolve"))}>{t("support.resolve")}</Button>
            </div>
          )}
          {can("reopen") && (
            <div className="space-y-2">
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} aria-label={t("support.reopen")} placeholder={tr("What still isn't right?")}
                className={clsx("w-full rounded-2xl p-3 text-sm ring-1 focus:ring-2 focus:outline-none", field)} />
              <Button variant={light ? "outline-light" : "secondary"} icon={<RotateCcw className="size-4" aria-hidden />} loading={busy === "reopen"} disabled={!body.trim()}
                onClick={() => run("reopen", `${base}/reopen`, { body }, t("support.reopen"))}>{t("support.reopen")}</Button>
            </div>
          )}
          {can("close") && (
            <Button variant="ghost" icon={<XCircle className="size-4" aria-hidden />} loading={busy === "close"}
              onClick={() => { if (window.confirm(t("support.closeConfirm"))) void run("close", `${base}/close`, {}, t("support.close")); }}>{t("support.close")}</Button>
          )}
        </div>
      )}

      {staffTools && (
        <form onSubmit={(e) => { e.preventDefault(); void run("note", `/admin/support/${c.id}/note`, { body: note }); }} className="space-y-2 rounded-3xl bg-warning-500/10 p-4 ring-1 ring-warning-500/30">
          <label htmlFor="case-note" className="flex items-center gap-1.5 text-sm font-semibold text-ink-900"><Lock className="size-4" aria-hidden />{t("support.internalNote")}</label>
          <textarea id="case-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="w-full rounded-2xl bg-white p-3 text-sm text-ink-900 ring-1 ring-ink-200 focus:ring-2 focus:ring-ink-900 focus:outline-none" />
          <Button variant="outline-light" size="sm" loading={busy === "note"} disabled={!note.trim()}><Tr>{"Add note"}</Tr></Button>
        </form>
      )}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { escalate: "escalated the case", resolve: "resolved the case", reopen: "reopened the case", close: "closed the case" };

function EventRow({ e, light }: { e: SupportEvent; light: boolean }) {
  const mine = e.author === "You";
  if (e.kind === "evidence") {
    return (
      <li className={clsx("flex", mine ? "justify-end" : "justify-start")}>
        <a href={e.evidenceUrl ?? "#"} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={e.evidenceUrl ?? ""} alt={`Image attached by ${e.author}`} className="max-h-48 max-w-[16rem] object-cover" />
        </a>
      </li>
    );
  }
  const action = KIND_LABEL[e.kind];
  return (
    <li className={clsx("flex", mine ? "justify-end" : "justify-start")}>
      <div className={clsx("max-w-[85%] rounded-2xl px-4 py-3 text-sm",
        e.internal ? "bg-warning-500/10 ring-1 ring-warning-500/30 text-ink-900"
          : mine ? "bg-volt-400 text-ink-950"
            : light ? "bg-white text-ink-900 ring-1 ring-ink-100" : "bg-white/[0.06] text-white")}>
        <p className={clsx("mb-1 text-xs font-semibold", mine ? "text-ink-800" : e.internal ? "text-warning-500" : light ? "text-ink-500" : "text-ink-300")}>
          {e.internal && <Lock className="me-1 inline size-3" aria-hidden />}{e.author}{action && ` ${action}`} · <LocalTime iso={e.at} style="relative" />
        </p>
        {e.body && <p className="whitespace-pre-line"><bdi>{e.body}</bdi></p>}
      </div>
    </li>
  );
}
