"use client";

import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button, ButtonLink } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";

/** Shown instead of admin tools until the staff member has an authenticator and has used it this session. */
export function StaffMfaGate({ enrolled }: { enrolled: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api("/me/mfa/verify", { method: "POST", body: { code } }); router.refresh(); }
    catch (err) { setError(err instanceof ApiError ? (err.fieldErrors().code ?? err.message) : "Couldn't verify"); }
    finally { setBusy(false); }
  }
  return (
    <Panel className="mx-auto max-w-lg">
      <ShieldAlert className="size-8 text-warning-500" aria-hidden />
      <h1 className="mt-3 font-display text-2xl font-bold text-ink-950">{enrolled ? "Confirm it's you" : "Two-step verification required"}</h1>
      {enrolled ? (
        <form onSubmit={verify} className="mt-4 space-y-3">
          <p className="text-sm text-ink-600">Admin tools need a code from your authenticator app every 12 hours.</p>
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" aria-label="Authenticator code" placeholder="123456"
            className="h-12 w-full rounded-2xl bg-white px-4 text-center font-mono text-xl tracking-[0.4em] ring-1 ring-ink-200 focus:ring-2 focus:ring-ink-900 focus:outline-none" />
          {error && <p className="text-sm text-danger-500" role="alert">{error}</p>}
          <Button type="submit" loading={busy} disabled={code.trim().length < 6} className="w-full">Verify</Button>
        </form>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-600">Staff accounts must protect access with an authenticator app before using moderation and admin tools.</p>
          <ButtonLink href="/me/settings#security" className="mt-4">Set it up</ButtonLink>
        </>
      )}
    </Panel>
  );
}
