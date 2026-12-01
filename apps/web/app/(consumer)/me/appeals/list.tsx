"use client";

import clsx from "clsx";
import { CheckCircle2, Gavel, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface EnforcementItem {
  id: string; targetType: string; action: string; policy: string; note: string; automatic: boolean; decidedAt: string; reversedAt: string | null;
  business: { id: string; name: string | null } | null;
  appeal: { id: string; status: "open" | "upheld" | "overturned"; statement: string; note: string | null; decidedAt: string | null } | null;
  canAppeal: boolean;
}

const ACTION: Record<string, string> = {
  remove: "Content removed", restrict_account: "Account restricted", suspend_account: "Account suspended",
  restrict_business: "Business restricted", suspend_business: "Business suspended",
};
const TARGET: Record<string, string> = { video: "video", comment: "comment", message: "message", story: "story", live_event: "live event", live_message: "live chat message", ad: "ad", user: "account", business: "business", broadcast: "broadcast", conversation: "conversation" };

export function AppealsList({ items, strikes }: { items: EnforcementItem[]; strikes: number }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(id: string) {
    setBusy(true);
    try {
      await api(`/enforcement/${id}/appeal`, { method: "POST", body: { statement: text } });
      toast("success", tr("Appeal sent. We'll notify you when it's reviewed."));
      setOpen(null); setText("");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? (e.fieldErrors().statement ?? e.message) : "Couldn't send"); }
    finally { setBusy(false); }
  }

  return (
    <>
      <div className={clsx("mt-6 flex items-center gap-3 rounded-2xl p-4 ring-1", strikes ? "bg-gold-400/10 ring-gold-500/30" : "bg-success-500/10 ring-success-500/30")}>
        {strikes ? <Gavel className="size-5 text-gold-400" aria-hidden /> : <ShieldCheck className="size-5 text-success-500" aria-hidden />}
        <p className="text-sm">
          <Tr>{strikes ? <><strong>{strikes}{" "}<Tr>{"active violation"}</Tr>{strikes === 1 ? "" : "s"}</strong>{" "}<Tr>{"in the last 90 days. 3 restrict your account; 5 suspend it. Successful appeals remove them."}</Tr></> : "Your account is in good standing."}</Tr>
        </p>
      </div>
      {items.length === 0 ? (
        <EmptyState tone="dark" className="mt-6" icon={<CheckCircle2 className="size-6" aria-hidden />} title={tr("No decisions")}><Tr>{"Nothing has been removed or restricted."}</Tr></EmptyState>
      ) : (
        <ul className="mt-6 space-y-4">
          {items.map((e) => (
            <li key={e.id} className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{ACTION[e.action] ?? e.action}</span>
                <span className="text-sm text-ink-400"><Tr>{"· your"}</Tr>{" "}{TARGET[e.targetType] ?? e.targetType}{e.business?.name && ` · ${e.business.name}`} · <LocalTime iso={e.decidedAt} style="date" /></span>
                {e.automatic && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-ink-300"><Tr>{"Automatic"}</Tr></span>}
                {e.reversedAt && <span className="rounded-full bg-success-500/15 px-2 py-0.5 text-xs font-semibold text-success-500"><Tr>{"Reversed"}</Tr></span>}
              </div>
              <p className="mt-2 text-sm"><span className="text-ink-400">{e.policy}:</span> {e.note}</p>
              {e.appeal && (
                <div className="mt-3 rounded-2xl bg-white/[0.03] p-3 text-sm ring-1 ring-white/10">
                  <p className="font-semibold"><Tr>{e.appeal.status === "open" ? "Appeal under review" : e.appeal.status === "overturned" ? "Appeal successful" : "Appeal reviewed — decision stands"}</Tr></p>
                  <p className="mt-1 text-ink-400"><Tr>{"You said: “"}</Tr>{e.appeal.statement}&rdquo;</p>
                  {e.appeal.note && <p className="mt-1 text-ink-300"><Tr>{"Reviewer:"}</Tr>{" "}{e.appeal.note}</p>}
                </div>
              )}
              {e.canAppeal && (open === e.id ? (
                <div className="mt-3 space-y-2">
                  <textarea value={text} onChange={(x) => setText(x.target.value)} rows={4} maxLength={2000} aria-label={tr("Why the decision is wrong")} placeholder={tr("Explain why this decision is wrong. Include any context the reviewer might have missed.")}
                    className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
                  <div className="flex gap-2"><Button size="sm" loading={busy} disabled={text.trim().length < 20} onClick={() => submit(e.id)}><Tr>{"Send appeal"}</Tr></Button><Button size="sm" variant="ghost" className="text-ink-300" onClick={() => setOpen(null)}><Tr>{"Cancel"}</Tr></Button></div>
                </div>
              ) : <Button className="mt-3" size="sm" variant="secondary" onClick={() => { setOpen(e.id); setText(""); }}><Tr>{"Appeal this decision"}</Tr></Button>)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
