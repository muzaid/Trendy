"use client";

import { Copy, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface Status { enabled: boolean; recoveryCodesLeft: number; requiredForStaff: boolean }

/** TOTP two-step verification: set up with any authenticator app, recovery codes shown once. */
export function TwoStep() {
  const tr = useTr();
  const toast = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Status>("/me/mfa").then(setStatus).catch(() => {});
  useEffect(() => { void load(); }, []);

  async function start() {
    setBusy(true);
    try { setSetup(await api("/me/mfa/setup", { method: "POST" })); setError(null); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't start setup"); }
    finally { setBusy(false); }
  }
  async function enable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ recoveryCodes: string[] }>("/me/mfa/enable", { method: "POST", body: { code } });
      setCodes(r.recoveryCodes); setSetup(null); setCode(""); setError(null); await load();
    } catch (err) { setError(err instanceof ApiError ? (err.fieldErrors().code ?? err.message) : "Couldn't verify"); }
    finally { setBusy(false); }
  }
  async function disable(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api("/me/mfa/disable", { method: "POST", body: { code } }); setCode(""); setError(null); toast("success", tr("Two-step verification is off")); await load(); }
    catch (err) { setError(err instanceof ApiError ? (err.fieldErrors().code ?? err.message) : "Couldn't turn it off"); }
    finally { setBusy(false); }
  }

  const codeInput = (
    <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" aria-label={tr("Authenticator code")} placeholder="123456" maxLength={9}
      className="h-11 w-40 rounded-xl bg-white/[0.04] px-3 text-center font-mono text-lg tracking-[0.3em] ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
  );

  return (
    <div className="mt-6 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
      <div className="flex items-start gap-3">
        {status?.enabled ? <ShieldCheck className="mt-0.5 size-5 text-success-500" aria-hidden /> : <KeyRound className="mt-0.5 size-5 text-ink-400" aria-hidden />}
        <div className="flex-1">
          <p className="font-semibold"><Tr>{"Two-step verification"}</Tr>{" "}<Tr>{status?.enabled ? "is on" : "is off"}</Tr></p>
          <p className="text-sm text-ink-400">
            <Tr>{status?.enabled
              ? `You'll enter a code from your authenticator app when you sign in and before sensitive business actions. ${status.recoveryCodesLeft} recovery codes left.`
              : "Protect your account with a code from an authenticator app (Google Authenticator, 1Password, Authy…)."}</Tr>
            <Tr>{status?.requiredForStaff && " Required for VYBE staff."}</Tr>
          </p>
        </div>
      </div>

      {codes && (
        <div className="mt-4 rounded-xl bg-gold-400/10 p-4 ring-1 ring-gold-500/30">
          <p className="text-sm font-semibold text-gold-400"><Tr>{"Save these recovery codes now — they won't be shown again."}</Tr></p>
          <p className="mt-1 text-xs text-ink-300"><Tr>{"Each works once if you lose your phone."}</Tr></p>
          <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden />} onClick={async () => { if (await copyText(codes.join("\n"))) toast("success", tr("Copied")); else toast("error", tr("Couldn't copy")); }}><Tr>{"Copy"}</Tr></Button>
            <Button size="sm" variant="ghost" className="text-ink-200" onClick={() => setCodes(null)}><Tr>{"I've saved them"}</Tr></Button>
          </div>
        </div>
      )}

      {!status?.enabled && !setup && !codes && <Button className="mt-4" size="sm" loading={busy} onClick={start}><Tr>{"Set up two-step verification"}</Tr></Button>}

      {setup && (
        <form onSubmit={enable} className="mt-4 space-y-3 text-sm">
          <p className="text-ink-300"><Tr>{"1. In your authenticator app, add an account using this key (or"}</Tr>{" "}<a href={setup.otpauthUrl} className="font-semibold text-volt-400 underline"><Tr>{"open it in your app"}</Tr></a>{" "}<Tr>{"on this device):"}</Tr></p>
          <code className="block rounded-xl bg-ink-950/60 px-3 py-2 font-mono text-base tracking-wider break-all select-all ring-1 ring-white/10">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <p className="text-ink-300"><Tr>{"2. Enter the 6-digit code it shows:"}</Tr></p>
          <div className="flex flex-wrap items-center gap-2">{codeInput}<Button type="submit" loading={busy} disabled={code.trim().length < 6}><Tr>{"Turn on"}</Tr></Button><Button type="button" variant="ghost" className="text-ink-300" onClick={() => setSetup(null)}><Tr>{"Cancel"}</Tr></Button></div>
          {error && <p className="text-danger-500" role="alert">{error}</p>}
        </form>
      )}

      {status?.enabled && !status.requiredForStaff && (
        <form onSubmit={disable} className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-400"><Tr>{"To turn it off, enter a current code:"}</Tr></span>{codeInput}
          <Button type="submit" size="sm" variant="secondary" icon={<ShieldOff className="size-4" aria-hidden />} loading={busy} disabled={code.trim().length < 6}><Tr>{"Turn off"}</Tr></Button>
          {error && <p className="w-full text-danger-500" role="alert">{error}</p>}
        </form>
      )}
    </div>
  );
}
