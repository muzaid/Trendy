"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"working" | "done" | { error: string }>(token ? "working" : { error: "This link is missing its token." });
  const started = useRef(false);
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true; // tokens are single-use: never submit twice (e.g. React strict-mode double effects)
    api("/auth/verify-email", { method: "POST", body: { token } })
      .then(() => setState("done"))
      .catch((e) => setState({ error: e instanceof ApiError ? e.message : "Something went wrong" }));
  }, [token]);

  if (state === "working") return <p className="mt-10 flex items-center gap-2 text-ink-300"><Spinner className="size-4" /><Tr>{"Confirming…"}</Tr></p>;
  if (state === "done") {
    return (
      <div className="mt-10 space-y-6">
        <p className="flex items-center gap-2 text-ink-100" role="status"><CheckCircle2 className="size-5 text-volt-400" aria-hidden /><Tr>{"Email confirmed. You'll now get the email updates you chose."}</Tr></p>
        <ButtonLink href="/me" size="lg" className="w-full"><Tr>{"Go to your profile"}</Tr></ButtonLink>
      </div>
    );
  }
  return <Alert kind="danger" className="mt-10">{state.error} <Link href="/me" className="underline"><Tr>{"Send a new link from your profile"}</Tr></Link>.</Alert>;
}

export default function VerifyEmailPage() {
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold"><Tr>{"Confirm your email"}</Tr></h1>
      <Suspense><Verify /></Suspense>
    </div>
  );
}
