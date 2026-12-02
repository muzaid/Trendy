"use client";

import { Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Places } from "@/lib/competition-types";

/**
 * Shows how many places are taken and lets the sponsor's team (or VYBE staff) change the participant limit while the
 * competition is scheduled or open. The server refuses a limit below the people already taking part.
 */
export function ParticipantLimitEditor({ competitionId, limit, participants, canEdit, staff = false }: {
  competitionId: string; limit: number | null; participants: number; canEdit: boolean; staff?: boolean;
}) {
  const tr = useTr();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [noLimit, setNoLimit] = useState(limit === null);
  const [value, setValue] = useState(String(limit ?? Math.max(participants, 1)));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function start() {
    setNoLimit(limit === null);
    setValue(String(limit ?? Math.max(participants, 1)));
    setReason("");
    setError(null);
    setOpen(true);
  }

  async function save() {
    const n = Math.floor(Number(value));
    if (!noLimit && (!Number.isFinite(n) || n < 1)) { setError(tr("Enter a whole number of 1 or more.")); return; }
    if (!noLimit && n < participants) { setError(`${tr("Set it to at least")} ${participants}: ${tr("that many people are already taking part.")}`); return; }
    if (staff && reason.trim().length < 5) { setError(tr("Say why you're changing it (kept in the audit log).")); return; }
    setBusy(true);
    try {
      await api<{ places: Places | null }>(`/competitions/${competitionId}/participant-limit`, { method: "PUT", body: { maxParticipants: noLimit ? null : n, reason: reason.trim() } });
      toast("success", tr("Participant limit updated"));
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr("Couldn't update the limit"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex items-center gap-1.5 font-semibold text-ink-900">
        <Users className="size-4 text-ink-500" aria-hidden />
        {limit === null ? <Tr>{"No limit"}</Tr> : <>{participants.toLocaleString("en")} / {limit.toLocaleString("en")}</>}
      </span>
      <span className="text-ink-500">
        {limit === null ? <>{participants.toLocaleString("en")}{" "}<Tr>{participants === 1 ? "participant" : "participants"}</Tr></>
          : <>{Math.max(0, limit - participants).toLocaleString("en")}{" "}<Tr>{limit - participants === 1 ? "place left" : "places left"}</Tr></>}
      </span>
      {canEdit && <Button size="sm" variant="outline-light" onClick={start}><Tr>{"Change limit"}</Tr></Button>}

      <Dialog open={open} onClose={() => setOpen(false)} title={tr("Participant limit")} tone="light">
        <div className="space-y-4 p-5">
          <p className="text-sm text-ink-600">
            {participants.toLocaleString("en")}{" "}<Tr>{participants === 1 ? "person is taking part now." : "people are taking part now."}</Tr>{" "}
            <Tr>{"Entrants see how many places are left. If the competition is live, its official rules are updated to a new version."}</Tr>
          </p>
          <Checkbox tone="light" checked={noLimit} onChange={(e) => { setNoLimit(e.target.checked); setError(null); }} label={tr("No limit")} />
          {!noLimit && (
            <Field tone="light" label={tr("Maximum participants")} error={error ?? undefined}>
              {(p) => <Input tone="light" {...p} type="number" inputMode="numeric" min={Math.max(1, participants)} max={1000000} value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} />}
            </Field>
          )}
          <Field tone="light" label={tr("Reason")} optional={!staff} hint={tr(staff ? "Required for VYBE staff. Kept in the audit log." : "Kept in the audit log.")}>
            {(p) => <Textarea tone="light" {...p} className="min-h-20" maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} />}
          </Field>
          {noLimit && error && <p className="text-[13px] text-danger-500">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button loading={busy} onClick={save}><Tr>{"Save limit"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
