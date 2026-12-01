"use client";

import { Scale } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { MyEntry } from "@/lib/competition-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const WINDOW_DAYS = 7;

/** Disqualification details and the entrant's appeal (reviewed by VYBE as a Support Center case). */
export function DisqualificationBox({ entry }: { entry: MyEntry }) {
  const tr = useTr();
  const d = entry.disqualification!;
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [statement, setStatement] = useState("");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const final = ["finalized", "archived"].includes(entry.competition.status);
  const withinWindow = now - new Date(d.createdAt).getTime() <= WINDOW_DAYS * 86_400_000;

  async function submit() {
    setBusy(true);
    try {
      const r = await api<{ caseId: string; reference: string }>(`/disqualifications/${d.id}/appeal`, { method: "POST", body: { statement } });
      toast("success", `Appeal sent. Case ${r.reference}`);
      setOpen(false);
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't send your appeal"); } finally { setBusy(false); }
  }

  return (
    <div className="mt-2 rounded-xl bg-danger-500/10 p-3 text-sm ring-1 ring-danger-500/25">
      <p className="font-semibold text-ink-100"><Tr>{"Disqualified:"}</Tr>{" "}{d.rule}</p>
      <p className="mt-1 text-ink-300">{d.reason}</p>
      {d.decision ? (
        <p className="mt-2 text-ink-200"><span className="font-semibold"><Tr>{"VYBE's decision:"}</Tr></span> <Tr>{d.decision === "reinstated" ? "your entry was reinstated." : "the disqualification stands."}</Tr> {d.decisionNote}</p>
      ) : d.appealedAt ? (
        <p className="mt-2 text-ink-200"><Tr>{"VYBE is reviewing your appeal. Results wait for the decision."}</Tr>{" "}{d.appealCaseId && <Link href={`/support/${d.appealCaseId}`} className="font-semibold underline"><Tr>{"View the case"}</Tr></Link>}</p>
      ) : !final && withinWindow ? (
        <Button size="sm" variant="secondary" className="mt-2" icon={<Scale className="size-4" aria-hidden />} onClick={() => setOpen(true)}><Tr>{"Appeal to VYBE"}</Tr></Button>
      ) : <p className="mt-2 text-xs text-ink-400"><Tr>{"The appeal window has closed."}</Tr></p>}
      <Dialog open={open} onClose={() => setOpen(false)} title={tr("Appeal this disqualification")}>
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-300"><Tr>{"VYBE's team (not the business) reviews appeals. Explain why the decision is wrong and what evidence you can share. You can add files in the support case afterwards."}</Tr></p>
          <Textarea value={statement} onChange={(e) => setStatement(e.target.value)} maxLength={2000} aria-label={tr("Your appeal")} className="min-h-32" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button disabled={statement.trim().length < 20} loading={busy} onClick={() => void submit()}><Tr>{"Send appeal"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
