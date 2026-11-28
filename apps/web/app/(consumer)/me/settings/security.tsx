"use client";

import { BellRing, CheckCircle2, ChevronRight, Gavel, KeyRound, MailWarning } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { TwoStep } from "./two-step";

export function ResendVerification({ compact }: { compact?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function resend() {
    setBusy(true);
    try { await api("/auth/resend-verification", { method: "POST" }); setSent(true); toast("success", "Link sent — check your inbox"); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't send"); }
    finally { setBusy(false); }
  }
  return sent ? <span className="text-sm text-ink-300">Sent. The link works for 48 hours.</span>
    : <Button size="sm" variant={compact ? "ghost" : "secondary"} className={compact ? "text-gold-400" : undefined} loading={busy} onClick={resend}>Resend confirmation email</Button>;
}

export function AccountSecurity({ email, emailVerified }: { email: string; emailVerified: boolean }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function change(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api("/me/password", { method: "POST", body: { currentPassword: current, newPassword: next } });
      setCurrent(""); setNext("");
      toast("success", "Password changed. Other devices were signed out.");
    } catch (err) {
      if (err instanceof ApiError) { const fe = err.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast("error", err.message); }
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-10 space-y-6">
      <Link href="/me/appeals" className="flex items-center gap-3 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 hover:bg-white/[0.06]">
        <Gavel className="size-5 text-volt-400" aria-hidden />
        <span className="flex-1"><span className="block font-semibold">Account status &amp; appeals</span><span className="text-sm text-ink-400">Decisions about your content or business, and how to appeal</span></span>
        <ChevronRight className="size-5 text-ink-400" aria-hidden />
      </Link>

      <Link href="/me/settings/notifications" className="flex items-center gap-3 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 hover:bg-white/[0.06]">
        <BellRing className="size-5 text-volt-400" aria-hidden />
        <span className="flex-1"><span className="block font-semibold">Notifications</span><span className="text-sm text-ink-400">Categories, email, quiet hours and business updates</span></span>
        <ChevronRight className="size-5 text-ink-400" aria-hidden />
      </Link>

      <section id="security" aria-labelledby="sec-h" className="scroll-mt-24 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="sec-h" className="flex items-center gap-2 font-display text-lg font-semibold"><KeyRound className="size-5 text-volt-400" aria-hidden />Sign-in &amp; security</h2>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
          <p className="flex items-center gap-2 text-sm">
            {emailVerified ? <CheckCircle2 className="size-4 text-success-500" aria-hidden /> : <MailWarning className="size-4 text-gold-400" aria-hidden />}
            {email} · {emailVerified ? "confirmed" : "not confirmed"}
          </p>
          {!emailVerified && <ResendVerification />}
        </div>
        <TwoStep />
        <form onSubmit={change} noValidate className="mt-5 space-y-4">
          <Field label="Current password" error={errors.currentPassword}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} invalid={!!errors.currentPassword} />}</Field>
          <Field label="New password" error={errors.newPassword} hint="At least 10 characters, with a letter and a number.">{(p) => <Input {...p} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!errors.newPassword} />}</Field>
          <div className="flex items-center gap-3">
            <Button type="submit" loading={busy} disabled={!current || !next}>Change password</Button>
            <span className="text-xs text-ink-400">Signs out your other devices. We&apos;ll also email you about it.</span>
          </div>
        </form>
      </section>
    </div>
  );
}
