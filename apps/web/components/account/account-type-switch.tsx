"use client";

import { Briefcase, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { api, ApiError } from "@/lib/api";

/**
 * Switch between a personal account (watch, enter, vote) and a business account (run competitions in Studio).
 * The server refuses a switch that would break something: open entries, or a business still owned.
 */
export function AccountTypeSwitch({ current, tone = "dark", after }: { current: "personal" | "business"; tone?: "dark" | "light"; after?: string }) {
  const tr = useTr();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const to = current === "personal" ? "business" : "personal";

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await api("/me/account-type", { method: "PUT", body: { accountType: to } });
      if (after) router.replace(after);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr("Couldn't switch your account"));
    } finally {
      setBusy(false);
    }
  }

  const light = tone === "light";
  const Icon = current === "personal" ? UserRound : Briefcase;
  return (
    <section aria-labelledby="account-type" className={light ? "rounded-3xl bg-white p-6 shadow-card ring-1 ring-ink-100" : "mt-10 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10"}>
      <h2 id="account-type" className="flex items-center gap-2 font-display text-xl font-semibold"><Icon className="size-5" aria-hidden /><Tr>{"Account type"}</Tr></h2>
      <p className={light ? "mt-2 text-sm text-ink-600" : "mt-2 text-sm text-ink-300"}>
        {current === "personal"
          ? <><Tr>{"You have a personal account: you can watch, enter competitions, vote and share."}</Tr>{" "}<Tr>{"Switch to a business account to run your own competitions and see who took part. Business accounts can't enter, vote in or like competition entries."}</Tr></>
          : <><Tr>{"You have a business account: Studio is your home, where you run your competitions and see who took part."}</Tr>{" "}<Tr>{"Switch to a personal account to enter competitions. You'll need to transfer or close your business first."}</Tr></>}
      </p>
      {error && <Alert kind="danger" className="mt-4">{error}</Alert>}
      <Button className="mt-4" variant={light ? "primary" : "secondary"} loading={busy} onClick={() => void go()}>
        <Tr>{to === "business" ? "Switch to a business account" : "Switch to a personal account"}</Tr>
      </Button>
    </section>
  );
}
