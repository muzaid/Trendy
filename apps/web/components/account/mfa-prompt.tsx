"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/**
 * Global two-step verification prompt. Any API call that answers "step_up_required" opens this; after a correct
 * code the person repeats what they were doing (we never replay requests automatically).
 */
export function MfaPrompt() {
  const tr = useTr();
  const toast = useToast();
  const [state, setState] = useState<{ code: string; message: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const on = (e: Event) => { setState((e as CustomEvent).detail); setCode(""); setError(null); };
    window.addEventListener("vybe:mfa", on);
    return () => window.removeEventListener("vybe:mfa", on);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/me/mfa/verify", { method: "POST", body: { code } });
      setState(null);
      toast("success", tr("Verified — please try that again."));
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().code ?? err.message) : "Couldn't verify");
    } finally { setBusy(false); }
  }

  if (!state) return null;
  const setup = state.code === "mfa_required";
  return (
    <Dialog open onClose={() => setState(null)} title={tr(setup ? "Set up two-step verification" : "Confirm it's you")}>
      <div className="space-y-4 p-5">
        <p className="flex gap-2 text-sm text-ink-300"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-volt-400" aria-hidden />{state.message}</p>
        {setup ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setState(null)}><Tr>{"Not now"}</Tr></Button>
            <Link href="/me/settings#security" onClick={() => setState(null)} className="inline-flex h-10 items-center rounded-full bg-volt-400 px-5 text-sm font-semibold text-ink-950"><Tr>{"Set it up"}</Tr></Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus aria-label={tr("Authenticator code")}
              placeholder="123456" maxLength={9} className="h-12 w-full rounded-2xl bg-white/[0.04] px-4 text-center font-mono text-xl tracking-[0.4em] ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
            {error && <p className="text-sm text-danger-500" role="alert">{error}</p>}
            <p className="text-xs text-ink-400"><Tr>{"Lost your phone? Use one of your recovery codes instead."}</Tr></p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setState(null)}><Tr>{"Cancel"}</Tr></Button>
              <Button type="submit" loading={busy} disabled={code.trim().length < 6}><Tr>{"Verify"}</Tr></Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
