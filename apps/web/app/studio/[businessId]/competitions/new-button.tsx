"use client";

import { COMPETITION_FORMATS, FORMAT_LABELS } from "@vybe/domain";
import clsx from "clsx";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const HINTS: Record<(typeof COMPETITION_FORMATS)[number], string> = {
  video_challenge: "Entrants post a video answering your brief.",
  product_launch: "Entrants feature a product you're launching.",
  hashtag_challenge: "Built around one required hashtag.",
  review_ugc: "Honest reviews and customer stories.",
  skill_contest: "Judged on skill — builds, recipes, techniques.",
};

export function NewCompetitionButton({ businessId }: { businessId: string }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<(typeof COMPETITION_FORMATS)[number]>("video_challenge");
  const [busy, setBusy] = useState(false);

  async function create() {
    if (title.trim().length < 4) return toast("error", tr("Give it a title of at least 4 characters"));
    setBusy(true);
    try {
      const { competition } = await api<{ competition: { id: string } }>(`/businesses/${businessId}/competitions`, { method: "POST", body: { title: title.trim(), format } });
      router.push(`/studio/${businessId}/competitions/${competition.id}`);
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't create the competition");
      setBusy(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} icon={<Plus className="size-4" aria-hidden />}><Tr>{"New competition"}</Tr></Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={tr("New competition")} tone="light">
        <div className="space-y-5 p-5">
          <Field tone="light" label={tr("Title")}>{(p) => <Input tone="light" {...p} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder={tr("The Spice Challenge")} autoFocus />}</Field>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink-800"><Tr>{"Format"}</Tr></legend>
            <div className="grid gap-2">
              {COMPETITION_FORMATS.map((f) => (
                <label key={f} className={clsx("flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1", format === f ? "bg-ink-50 ring-ink-900" : "ring-ink-200 hover:ring-ink-400")}>
                  <input type="radio" name="format" checked={format === f} onChange={() => setFormat(f)} className="mt-1 accent-ink-900" />
                  <span><span className="block text-sm font-semibold text-ink-900"><Tr>{String(FORMAT_LABELS[f] ?? "")}</Tr></span><span className="block text-xs text-ink-500">{HINTS[f]}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="text-ink-600" onClick={() => setOpen(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button onClick={create} loading={busy}><Tr>{"Create draft"}</Tr></Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
