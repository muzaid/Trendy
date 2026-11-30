"use client";

import clsx from "clsx";
import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

/** Review a verified interaction (completed booking or used loyalty reward). The API checks eligibility. */
export function ReviewForm({ basisType, basisId, businessName }: { basisType: "booking" | "loyalty_redemption"; basisId: string; businessName: string }) {
  const router = useRouter();
  const toast = useToast();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ review: { status: string; note?: string } }>("/reviews", { method: "POST", body: { basisType, basisId, rating, body } });
      setDone(r.review.note ?? "Thanks — your review is live.");
      toast("success", "Review posted");
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Couldn't post your review");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p className="text-sm text-ink-200" role="status">{done}</p>;
  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset>
        <legend className="text-sm font-semibold text-white">How was {businessName}?</legend>
        <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="rounded-md p-0.5 focus-visible:ring-2 focus-visible:ring-volt-400">
              <Star className={clsx("size-7", n <= rating ? "fill-gold-400 text-gold-400" : "text-ink-400")} aria-hidden />
            </button>
          ))}
        </div>
      </fieldset>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={1000} aria-label="Your review (optional)" placeholder="What stood out? (optional)"
        className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
      <p className="text-xs text-ink-400">Your name and review are public on the business&apos;s page, marked as a verified visit.</p>
      <Button type="submit" loading={busy} disabled={!rating}>Post review</Button>
    </form>
  );
}
