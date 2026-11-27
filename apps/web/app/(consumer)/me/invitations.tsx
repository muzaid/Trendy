"use client";

import { ROLE_LABELS } from "@vybe/domain";
import { MailOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Invitation } from "@/lib/types";

export function Invitations({ invitations }: { invitations: Invitation[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function respond(inv: Invitation, action: "accept" | "decline") {
    setBusy(`${inv.id}:${action}`);
    try {
      await api(`/me/invitations/${inv.id}/${action}`, { method: "POST" });
      toast("success", action === "accept" ? `You joined ${inv.business.name}` : "Invitation declined");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="inv-h" className="mt-8 rounded-3xl bg-volt-400/[0.06] p-6 ring-1 ring-volt-400/30">
      <h2 id="inv-h" className="flex items-center gap-2 font-display text-xl font-semibold"><MailOpen className="size-5 text-volt-400" aria-hidden />Team invitations</h2>
      <ul className="mt-4 space-y-3">
        {invitations.map((inv) => (
          <li key={inv.id} className="flex flex-col gap-4 rounded-2xl bg-ink-900/60 p-4 sm:flex-row sm:items-center">
            <Avatar name={inv.business.name} src={inv.business.logoUrl} size={44} square />
            <p className="flex-1 text-sm text-ink-200">
              <span className="font-semibold text-white">{inv.invitedBy?.displayName ?? "A team admin"}</span> invited you to join{" "}
              <span className="font-semibold text-white">{inv.business.name}</span> as <span className="font-semibold text-volt-400">{ROLE_LABELS[inv.role]}</span>.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" loading={busy === `${inv.id}:decline`} disabled={!!busy} onClick={() => respond(inv, "decline")}>Decline</Button>
              <Button size="sm" loading={busy === `${inv.id}:accept`} disabled={!!busy} onClick={() => respond(inv, "accept")}>Accept</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
