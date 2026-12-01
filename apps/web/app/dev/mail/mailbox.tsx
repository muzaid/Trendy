"use client";

import clsx from "clsx";
import { FlaskConical, Inbox, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { api, ApiError } from "@/lib/api";

interface Mail { id: string; to: string; subject: string; text: string; html: string; tag: string; sentAt: string }

export function Mailbox() {
  const [data, setData] = useState<Mail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [to, setTo] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await api<{ data: Mail[] }>(`/dev/mail${to ? `?to=${encodeURIComponent(to)}` : ""}`);
      setData(r.data);
      setError(null);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Couldn't load the mock mailbox"); }
  }, [to]);
  useEffect(() => { void load(); }, [load]);
  const current = data?.find((m) => m.id === open) ?? data?.[0] ?? null;

  return (
    <div className="theme-light min-h-dvh bg-ink-50">
      <div className="border-b border-warning-500/40 bg-warning-50 px-5 py-3 text-sm text-ink-800">
        <p className="mx-auto flex max-w-6xl items-center gap-2"><FlaskConical className="size-4 text-warning-500" aria-hidden />
          <strong>Mock email provider — development only.</strong> Nothing here was actually sent. The list resets when the API restarts.
        </p>
      </div>
      <div className="mx-auto max-w-6xl px-5 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold text-ink-950">Mock mailbox</h1>
            <p className="mt-1 text-ink-500">Verification, password reset, notification and broadcast emails. <Link href="/feed" className="underline">Back to VYBE</Link></p>
          </div>
          <div className="flex gap-2">
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Filter by recipient" aria-label="Filter by recipient"
              className="h-9 rounded-full bg-white px-4 text-sm ring-1 ring-ink-200 focus:ring-2 focus:ring-ink-900 focus:outline-none" />
            <Button size="sm" variant="outline-light" icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => void load()}>Refresh</Button>
          </div>
        </div>
        {error && <p className="mt-6 text-danger-500">{error}</p>}
        {data && data.length === 0 && (
          <div className="mt-10 grid place-items-center rounded-3xl border border-dashed border-ink-200 bg-white px-6 py-16 text-center">
            <Inbox className="size-8 text-ink-400" aria-hidden /><p className="mt-3 font-semibold text-ink-800">No emails yet</p>
            <p className="text-sm text-ink-500">Try “Forgot password” or sign up with a new account.</p>
          </div>
        )}
        {data && data.length > 0 && (
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[340px_1fr]">
            <ul className="max-h-[75dvh] overflow-y-auto rounded-3xl bg-white ring-1 ring-ink-100">
              {data.map((m) => (
                <li key={m.id}>
                  <button onClick={() => setOpen(m.id)} className={clsx("w-full border-b border-ink-100 px-4 py-3 text-start hover:bg-ink-50", current?.id === m.id && "bg-volt-400/15")}>
                    <span className="block truncate text-sm font-semibold text-ink-900">{m.subject}</span>
                    <span className="block truncate text-xs text-ink-500">to {m.to} · {m.tag}</span>
                    <span className="block text-xs text-ink-400"><LocalTime iso={m.sentAt} style="relative" /></span>
                  </button>
                </li>
              ))}
            </ul>
            {current && (
              <article className="overflow-hidden rounded-3xl bg-white ring-1 ring-ink-100">
                <header className="border-b border-ink-100 px-5 py-4">
                  <h2 className="font-semibold text-ink-950">{current.subject}</h2>
                  <p className="text-sm text-ink-500">To {current.to}</p>
                </header>
                {/* Sandboxed: no scripts, links open in a new tab. */}
                <iframe title="Email preview" srcDoc={current.html.replace("<head>", "<head><base target=\"_blank\">").replace("<html>", "<html><head><base target=\"_blank\"></head>")} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-[64dvh] w-full" />
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
