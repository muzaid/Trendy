"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";

export function InvitationActions({ competitionId }: { competitionId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(decision: "accept" | "decline") {
    setBusy(decision);
    try {
      await api(`/competitions/${competitionId}/judging/${decision}`, { method: "POST" });
      toast("success", decision === "accept" ? "You're on the panel" : "Invitation declined");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Something went wrong"); } finally { setBusy(null); }
  }
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="ghost" loading={busy === "decline"} onClick={() => void act("decline")}><Tr>{"Decline"}</Tr></Button>
      <Button size="sm" loading={busy === "accept"} onClick={() => void act("accept")}><Tr>{"Accept"}</Tr></Button>
    </div>
  );
}
