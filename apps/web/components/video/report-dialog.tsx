"use client";

import { REPORT_REASONS } from "@vybe/domain";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  spam: "Spam",
  scam_or_fraud: "Scam or fraud",
  misleading_competition: "Misleading competition or prize",
  counterfeit: "Counterfeit or restricted product",
  hate_or_harassment: "Hate or harassment",
  violence: "Violence or dangerous acts",
  adult_content: "Adult content",
  minor_safety: "Child safety concern",
  intellectual_property: "Intellectual property",
  other: "Something else",
};

export function ReportDialog({ open, onClose, targetType, targetId }: { open: boolean; onClose: () => void; targetType: "video" | "comment" | "business" | "story" | "live_event" | "live_message" | "ad" | "review" | "community_post"; targetId: string }) {
  const tr = useTr();
  const toast = useToast();
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number] | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  async function submit() {
    if (!reason) return;
    setSending(true);
    try {
      await api("/reports", { method: "POST", body: { targetType, targetId, reason, details: details.trim() || undefined } });
      toast("success", tr("Thanks — our Trust & Safety team will review this."));
      onClose();
      setReason(null);
      setDetails("");
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Could not send the report");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Report this ${targetType.replace("live_event", "live event").replace("live_message", "message")}`}>
      <div className="space-y-4 p-5">
        <fieldset>
          <legend className="mb-3 text-sm text-ink-300"><Tr>{"Why are you reporting it?"}</Tr></legend>
          <div className="space-y-1">
            {REPORT_REASONS.map((r) => (
              <label key={r} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-white/5">
                <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="size-4 accent-volt-400" />
                <Tr>{String(LABELS[r] ?? "")}</Tr>
              </label>
            ))}
          </div>
        </fieldset>
        {reason && (
          <label className="block text-sm">
            <span className="mb-1.5 block text-ink-300"><Tr>{"Anything else we should know? (optional)"}</Tr></span>
            <Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} className="min-h-20" />
          </label>
        )}
        <Button className="w-full" disabled={!reason} loading={sending} onClick={submit}><Tr>{"Submit report"}</Tr></Button>
      </div>
    </Dialog>
  );
}
