"use client";

import { REPORT_REASONS } from "@vybe/domain";
import { ArrowLeft, Ban, Flag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Thread, type ThreadData } from "@/components/inbox/thread";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const REASON_LABEL: Record<string, string> = {
  spam: "Spam", scam_or_fraud: "Scam or fraud", misleading_competition: "Misleading competition", counterfeit: "Counterfeit goods",
  hate_or_harassment: "Hate or harassment", violence: "Violence", adult_content: "Adult content", minor_safety: "Child safety",
  intellectual_property: "Intellectual property", other: "Something else",
};

export function ConsumerThread({ id, initial }: { id: string; initial: ThreadData }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState<string>("spam");
  const b = data.conversation.business;

  async function block(on: boolean) {
    try {
      await api(`/conversations/${id}/${on ? "block" : "unblock"}`, { method: "POST" });
      toast("success", on ? `${b.name} is blocked. They can't message you or send you updates.` : `${b.name} is unblocked.`);
      setData(await api<ThreadData>(`/conversations/${id}`));
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); }
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-4rem)] max-w-2xl flex-col px-0 sm:px-5 sm:py-6 md:h-[calc(100dvh-4rem)]">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white/[0.02] ring-white/10 sm:rounded-3xl sm:ring-1">
        <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <Link href="/inbox" className="rounded-full p-1.5 hover:bg-white/10" aria-label={tr("Back to inbox")}><ArrowLeft className="size-5" /></Link>
          <Avatar name={b.name} src={b.logoUrl} size={36} square />
          <Link href={`/b/${b.slug}`} className="min-w-0 flex-1 truncate font-semibold hover:underline"><bdi>{b.name}</bdi></Link>
          <Button size="sm" variant="ghost" className="text-ink-300" icon={<Flag className="size-4" aria-hidden />} onClick={() => setReport(true)}><Tr>{"Report"}</Tr></Button>
          <Button size="sm" variant="ghost" className="text-ink-300" icon={<Ban className="size-4" aria-hidden />} onClick={() => void block(!data.conversation.youBlocked)}>
            <Tr>{data.conversation.youBlocked ? "Unblock" : "Block"}</Tr>
          </Button>
        </header>
        {data.conversation.status === "request" && <p className="border-b border-white/10 px-4 py-2 text-xs text-ink-400"><Tr>{"Waiting for"}</Tr>{" "}<bdi>{b.name}</bdi>{" "}<Tr>{"to reply. They see your message in their team inbox."}</Tr></p>}
        <Thread id={id} initial={data} onChange={setData} />
      </div>
      <Dialog open={report} onClose={() => setReport(false)} title={`Report ${b.name}`}>
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-400"><Tr>{"VYBE's trust team reviews reports. The business isn't told who reported them."}</Tr></p>
          <Select value={reason} onChange={(e) => setReason(e.target.value)} aria-label={tr("Reason")}>
            {REPORT_REASONS.map((r) => <option key={r} value={r}>{REASON_LABEL[r] ?? r}</option>)}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReport(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button variant="danger" onClick={async () => {
              try { await api(`/conversations/${id}/report`, { method: "POST", body: { reason } }); toast("success", tr("Thanks — we'll review it.")); setReport(false); }
              catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't send report"); }
            }}><Tr>{"Send report"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
