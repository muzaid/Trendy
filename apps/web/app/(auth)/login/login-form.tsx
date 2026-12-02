"use client";

import { loginSchema } from "@vybe/domain";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const DEMO = [
  { email: "layla@saffronandsalt.example", who: "Business owner · Saffron & Salt" },
  { email: "omar@saffronandsalt.example", who: "Content editor · Saffron & Salt" },
  { email: "jake@northwindoutdoor.example", who: "Business owner · Northwind Outdoor" },
  { email: "sofia@example.com", who: "Consumer · Brazil" },
  { email: "compete@example.com", who: "Ready to compete · no entries yet" },
];

export function LoginForm({ next, showDemo }: { next: string; showDemo: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");

  async function onCode(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setLoading(true);
    try {
      await api("/auth/mfa", { method: "POST", body: { challenge, code } });
      router.replace(next);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { setChallenge(null); setCode(""); setFormError("That sign-in expired. Enter your password again."); }
      else setFormError(err instanceof ApiError ? (err.fieldErrors().code ?? err.message) : "Could not verify");
      setLoading(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const r = await api<{ mfaRequired?: boolean; challenge?: string }>("/auth/login", { method: "POST", body: parsed.data });
      if (r.mfaRequired && r.challenge) { setChallenge(r.challenge); setLoading(false); return; }
      router.replace(next);
      router.refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not log in");
      setLoading(false);
    }
  }

  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold"><Tr>{"Welcome back"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"New to VYBE?"}</Tr>{" "}<Link href={`/signup${next !== "/feed" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-volt-400 hover:underline"><Tr>{"Create an account"}</Tr></Link>
      </p>

      {challenge ? (
        <form onSubmit={onCode} noValidate className="mt-10 space-y-5">
          {formError && <Alert kind="danger">{formError}</Alert>}
          <p className="text-ink-300"><Tr>{"Enter the 6-digit code from your authenticator app, or one of your recovery codes."}</Tr></p>
          <Field label={tr("Verification code")}>{(p) => <Input {...p} inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />}</Field>
          <Button type="submit" size="lg" loading={loading} disabled={code.trim().length < 6} className="w-full"><Tr>{"Verify and log in"}</Tr></Button>
          <button type="button" onClick={() => { setChallenge(null); setCode(""); }} className="w-full text-center text-sm font-semibold text-ink-300 hover:text-white"><Tr>{"Use a different account"}</Tr></button>
        </form>
      ) : (
      <form onSubmit={onSubmit} noValidate className="mt-10 space-y-5">
        {formError && <Alert kind="danger">{formError}</Alert>}
        <Field label={tr("Email")} error={errors.email}>
          {(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!errors.email} placeholder={tr("you@company.com")} />}
        </Field>
        <Field label={tr("Password")} error={errors.password}>
          {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />}
        </Field>
        <Button type="submit" size="lg" loading={loading} className="w-full"><Tr>{"Log in"}</Tr></Button>
        <p className="text-center text-sm"><Link href="/forgot-password" className="font-semibold text-ink-300 hover:text-white hover:underline"><Tr>{"Forgot your password?"}</Tr></Link></p>
      </form>
      )}

      {showDemo && (
        <div className="mt-10 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
          <p className="text-xs font-semibold tracking-wide text-ink-400 uppercase"><Tr>{"Local demo accounts · password VybeDemo2026!"}</Tr></p>
          <ul className="mt-3 space-y-1">
            {DEMO.map((d) => (
              <li key={d.email}>
                <button
                  type="button"
                  onClick={() => { setEmail(d.email); setPassword("VybeDemo2026!"); }}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-start text-sm hover:bg-white/5"
                >
                  <span className="text-ink-100">{d.email}</span>
                  <span className="text-xs text-ink-400">{d.who}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
