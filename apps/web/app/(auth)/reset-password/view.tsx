"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { ButtonLink, Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError("The passwords don't match."); return; }
    setError(null);
    setLoading(true);
    try {
      await api("/auth/reset-password", { method: "POST", body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().password ?? err.message) : "Something went wrong");
    } finally { setLoading(false); }
  }

  if (!token) return <Alert kind="danger" className="mt-10">This link is missing its token. <Link href="/forgot-password" className="underline">Request a new one</Link>.</Alert>;
  if (done) {
    return (
      <div className="mt-10 space-y-6">
        <p className="flex items-center gap-2 text-ink-100" role="status"><CheckCircle2 className="size-5 text-volt-400" aria-hidden />Password updated. You&apos;ve been signed out on every device.</p>
        <ButtonLink href="/login" size="lg" className="w-full">Log in</ButtonLink>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="mt-10 space-y-5">
      {error && <Alert kind="danger">{error}{error.includes("expired") && <> <Link href="/forgot-password" className="underline">Request a new link</Link>.</>}</Alert>}
      <Field label="New password" hint="At least 10 characters, with a letter and a number.">{(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
      <Field label="Confirm new password">{(p) => <Input {...p} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
      <Button type="submit" size="lg" loading={loading} className="w-full">Set new password</Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold">Choose a new password</h1>
      <p className="mt-2 text-ink-300">Resetting signs you out everywhere, for safety.</p>
      <Suspense><ResetForm /></Suspense>
    </div>
  );
}
