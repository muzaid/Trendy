"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export default function ForgotPasswordPage() {
  const tr = useTr();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const r = await api<{ message: string }>("/auth/forgot-password", { method: "POST", body: { email } });
      setSent(r.message);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().email ?? err.message) : "Something went wrong");
    } finally { setLoading(false); }
  }

  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold"><Tr>{"Reset your password"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"We'll email you a link to choose a new one."}</Tr></p>
      {sent ? (
        <div className="mt-10 space-y-4">
          <div className="flex gap-3 rounded-2xl bg-volt-400/10 p-4 ring-1 ring-volt-400/30">
            <MailCheck className="mt-0.5 size-5 shrink-0 text-volt-400" aria-hidden />
            <p className="text-sm text-ink-100" role="status">{sent}</p>
          </div>
          {process.env.NODE_ENV !== "production" && (
            <p className="text-sm text-ink-400"><Tr>{"Local development: emails go to the"}</Tr>{" "}<Link href="/dev/mail" className="font-semibold text-volt-400 underline"><Tr>{"mock mailbox"}</Tr></Link><Tr>{", not a real inbox."}</Tr></p>
          )}
          <Link href="/login" className="inline-block text-sm font-semibold text-ink-300 hover:text-white hover:underline"><Tr>{"Back to log in"}</Tr></Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-10 space-y-5">
          {error && <Alert kind="danger">{error}</Alert>}
          <Field label={tr("Email")}>{(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
          <Button type="submit" size="lg" loading={loading} className="w-full"><Tr>{"Send reset link"}</Tr></Button>
          <p className="text-center text-sm"><Link href="/login" className="font-semibold text-ink-300 hover:text-white hover:underline"><Tr>{"Back to log in"}</Tr></Link></p>
        </form>
      )}
    </div>
  );
}
