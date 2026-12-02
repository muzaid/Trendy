"use client";

import { extractHashtags } from "@vybe/domain";
import clsx from "clsx";
import { CheckCircle2, Circle, Trophy } from "lucide-react";
import Link from "next/link";
import { Countdown } from "@/components/competition/countdown";
import { Tr } from "@/components/i18n/tr";

/** What Create needs to post a video and enter a challenge in one step. */
export interface EntryChallenge {
  id: string;
  title: string;
  business: string;
  hashtag: string | null;
  endAt: string | null;
  topPrize: string | null;
  reward: string | null;
  instructions: string;
  minSec: number;
  maxSec: number;
  requireProduct: boolean;
  products: { id: string; title: string }[];
  /** Public vote decides (share "vote for me"); objective competitions still use the full entry form for results. */
  voting: boolean;
  objective: boolean;
  eligible: boolean;
  reasons: string[];
}

export function ChallengeCard({ c }: { c: EntryChallenge }) {
  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-gold-400/10 p-5 ring-1 ring-gold-500/30 sm:flex-row sm:items-center">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold-400 text-ink-950"><Trophy className="size-6" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-gold-300"><bdi>{c.business}</bdi> · <Tr>{"Challenge"}</Tr></p>
        <p className="font-display text-xl font-bold"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></p>
        <p className="mt-1 text-sm text-ink-300">
          {c.topPrize && <><Tr>{"Top prize"}</Tr>{" "}<bdi>{c.topPrize}</bdi></>}
          {c.reward && <>{c.topPrize ? " · " : ""}<Tr>{"Every eligible entry gets"}</Tr>{" "}<bdi>{c.reward}</bdi></>}
        </p>
      </div>
      {c.endAt && <div className="text-sm"><p className="mb-1 text-xs font-semibold text-ink-400 uppercase"><Tr>{"Ends in"}</Tr></p><Countdown to={c.endAt} compact /></div>}
    </div>
  );
}

export interface ChecklistState { lengthOk: boolean | null; hashtagOk: boolean; productOk: boolean }

/** The entry rules, ticked off live while the person makes their video, so the entry isn't rejected later. */
export function checklistFor(c: EntryChallenge, durationMs: number | null, caption: string, productId: string | null): ChecklistState {
  const secs = durationMs === null ? null : durationMs / 1000;
  return {
    lengthOk: secs === null ? null : secs >= c.minSec && secs <= c.maxSec,
    hashtagOk: !c.hashtag || extractHashtags(caption).includes(c.hashtag),
    productOk: !c.requireProduct || !!productId,
  };
}

export function EntryChecklist({ c, state, productId, onProduct, accept, onAccept, consent, onConsent }: {
  c: EntryChallenge; state: ChecklistState; productId: string | null; onProduct: (id: string | null) => void;
  accept: boolean; onAccept: (v: boolean) => void; consent: boolean; onConsent: (v: boolean) => void;
}) {
  const Item = ({ ok, children }: { ok: boolean | null; children: React.ReactNode }) => (
    <li className={clsx("flex items-start gap-2.5 text-sm", ok ? "text-white" : "text-ink-300")}>
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-volt-400" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden />}
      <span>{children}<span className="sr-only">{ok ? " ✓" : ""}</span></span>
    </li>
  );
  return (
    <section className="space-y-4 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10" aria-labelledby="entry-check">
      <h2 id="entry-check" className="font-display text-lg font-semibold"><Tr>{"Your entry checklist"}</Tr></h2>
      <p className="text-sm text-ink-300" dir="auto">{c.instructions}</p>
      <ul className="space-y-2">
        <Item ok={state.lengthOk}><Tr>{"Video length"}</Tr>{` ${c.minSec}–${c.maxSec}s`}{state.lengthOk === null && <span className="text-ink-500"> · <Tr>{"checked after upload"}</Tr></span>}</Item>
        {c.hashtag && <Item ok={state.hashtagOk}><Tr>{"Caption includes"}</Tr>{` #${c.hashtag}`}</Item>}
        {c.requireProduct && (
          <li>
            <Item ok={state.productOk}><Tr>{"Show one of the challenge products"}</Tr></Item>
            <select value={productId ?? ""} onChange={(e) => onProduct(e.target.value || null)} className="mt-2 w-full rounded-xl bg-white/[0.04] px-3 py-2 text-sm ring-1 ring-white/10">
              <option value="">{"—"}</option>
              {c.products.map((p) => <option key={p.id} value={p.id}><Tr>{String(p.title ?? "")}</Tr></option>)}
            </select>
          </li>
        )}
      </ul>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={accept} onChange={(e) => onAccept(e.target.checked)} className="mt-0.5 size-4 accent-volt-400" />
        <span><Tr>{"I accept the"}</Tr>{" "}<Link href={`/c/${c.id}#rules`} target="_blank" className="underline"><Tr>{"official rules"}</Tr></Link></span>
      </label>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => onConsent(e.target.checked)} className="mt-0.5 size-4 accent-volt-400" />
        <span><Tr>{"If I win, show my name and entry publicly (optional)"}</Tr></span>
      </label>
    </section>
  );
}
