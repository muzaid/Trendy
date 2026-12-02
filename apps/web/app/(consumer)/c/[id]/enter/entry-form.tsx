"use client";

import clsx from "clsx";
import { Check, CheckCircle2, Lock, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import type { CompetitionDetail } from "@/lib/competition-types";
import { duration } from "@/lib/format";
import type { VideoDto } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { ShareButton } from "@/components/share/share-button";
import { VOTE_METHODS, type JudgingMethod } from "@vybe/domain";
import { useFormatLocale } from "@/components/i18n/provider";

type MyVideo = VideoDto & { moderationStatus: string };

/** Client-side hint only — the server re-checks every rule when you submit. */
function problemsFor(v: MyVideo, d: CompetitionDetail["competition"], entered: Set<string>) {
  const r = d.entryRules;
  const out: string[] = [];
  if (entered.has(v.id)) out.push("Already entered");
  if (v.status !== "published") out.push(v.status === "draft" ? "Still a draft" : "Not published");
  else if (v.visibility !== "public") out.push("Not public");
  if (v.moderationStatus !== "approved") out.push("In review");
  if (r.newVideosOnly && v.publishedAt && new Date(v.publishedAt) < new Date(d.startAt)) out.push("Posted before the competition opened");
  if (r.requiredHashtag && !v.hashtags.includes(r.requiredHashtag)) out.push(`Missing #${r.requiredHashtag}`);
  if (v.durationMs && (v.durationMs < r.minDurationSec * 1000 || v.durationMs > r.maxDurationSec * 1000)) out.push(`Must be ${r.minDurationSec}–${r.maxDurationSec}s`);
  return out;
}

export function EntryForm({ detail, videos, preselect }: { detail: CompetitionDetail; videos: MyVideo[]; preselect: string | null }) {
  const tr = useTr();
  const loc = useFormatLocale();
  const router = useRouter();
  const c = detail.competition;
  const entered = new Set((detail.viewer?.entries ?? []).filter((e) => e.status !== "withdrawn").map((e) => e.videoId));
  const ranked = videos.map((v) => ({ v, problems: problemsFor(v, c, entered) })).sort((a, b) => a.problems.length - b.problems.length);
  const firstOk = ranked.find((x) => x.problems.length === 0)?.v.id ?? null;
  const [videoId, setVideoId] = useState<string | null>(preselect && ranked.some((x) => x.v.id === preselect && x.problems.length === 0) ? preselect : firstOk);
  const [productId, setProductId] = useState<string | null>(null);
  const [accept, setAccept] = useState(false);
  const [consent, setConsent] = useState(false);
  const objective = c.judgingMethod === "objective" ? c.judgingConfig.objective : null;
  const [claimed, setClaimed] = useState("");
  const [evidence, setEvidence] = useState("");
  const objectiveOk = !objective || (claimed !== "" && !Number.isNaN(Number(claimed)) && evidence.trim().length >= 10);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; status: string } | null>(null);

  if (detail.viewer && !detail.viewer.eligibility.eligible) {
    return (
      <Alert kind="warning" title={tr("You can't enter this competition")} className="mt-8">
        <ul className="list-disc ps-4">{detail.viewer.eligibility.reasons.map((r) => <li key={r.code}><Tr>{r.message}</Tr></li>)}</ul>
      </Alert>
    );
  }

  async function submit() {
    if (!videoId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ entry: { id: string; status: string } }>(`/competitions/${c.id}/entries`, { method: "POST", body: { videoId, productId, acceptRules: true, publicConsent: consent, ...(objective ? { objective: { claimedValue: Number(claimed), evidenceNote: evidence } } : {}) } });
      setDone(res.entry);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't submit your entry");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mt-10 rounded-3xl bg-white/[0.03] p-8 text-center ring-1 ring-white/10">
        <CheckCircle2 className="mx-auto size-12 text-volt-400" aria-hidden />
        <h2 className="mt-4 font-display text-2xl font-bold"><Tr>{"You're in!"}</Tr></h2>
        <p className="mx-auto mt-2 max-w-md text-ink-300">
          <Tr>{done.status === "accepted" ? "Your entry has been accepted." : `${c.business.name} will review your entry. You'll see the outcome on the competition page and in My entries.`}</Tr>
          {c.reward ? ` Once accepted, you qualify for ${c.reward.title} (first ${c.reward.cap.toLocaleString(loc)}).` : ""}
        </p>
        {/* The best moment to share: right after entering. Accepted entries share their entry page (with voting when the
            competition is decided by votes); entries still in review share the video itself. */}
        <div className="mx-auto mt-6 max-w-sm rounded-2xl bg-volt-400/10 p-4 ring-1 ring-volt-400/30">
          <p className="text-sm font-semibold"><Tr>{VOTE_METHODS.includes(c.judgingMethod as JudgingMethod) ? "Votes decide the winners. Ask your friends to vote for you!" : "Show your entry to friends and followers."}</Tr></p>
          <ShareButton variant="primary" size="lg" className="mt-3 w-full" label={tr("Share your entry")}
            path={done.status === "accepted" ? `/c/${c.id}/e/${done.id}` : `/v/${videoId}`}
            title={c.title}
            text={VOTE_METHODS.includes(c.judgingMethod as JudgingMethod) ? `${tr("I entered")} ${c.title} ${tr("on VYBE. Tap to vote for my entry!")}` : `${tr("I entered")} ${c.title} ${tr("on VYBE. Watch my entry!")}`}
            image={videos.find((v) => v.id === videoId)?.posterUrl ?? null} videoId={videoId ?? undefined} />
        </div>
        <div className="mt-5 flex justify-center gap-3">
          <ButtonLink href={`/c/${c.id}`} variant="secondary"><Tr>{"Back to the competition"}</Tr></ButtonLink>
          <ButtonLink href="/me/entries" variant="secondary"><Tr>{"My entries"}</Tr></ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-8">
      <section aria-labelledby="pick">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="pick" className="font-display text-xl font-semibold"><Tr>{"1. Choose your video"}</Tr></h2>
          <ButtonLink href={`/create?competition=${c.id}`} size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />}><Tr>{"Post a new video"}</Tr></ButtonLink>
        </div>
        {ranked.length === 0 ? (
          <p className="rounded-2xl bg-white/[0.03] p-5 text-sm text-ink-300 ring-1 ring-white/10"><Tr>{"You haven't posted any videos yet. Post one for this competition"}</Tr>{c.entryRules.requiredHashtag ? ` — we'll add #${c.entryRules.requiredHashtag} to the caption for you` : ""}.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label={tr("Your videos")}>
            {ranked.map(({ v, problems }) => {
              const ok = problems.length === 0;
              const on = videoId === v.id;
              return (
                <li key={v.id}>
                  <button type="button" role="radio" aria-checked={on} disabled={!ok} onClick={() => setVideoId(v.id)}
                    className={clsx("relative block aspect-[9/16] w-full overflow-hidden rounded-2xl text-start ring-2 transition", on ? "ring-volt-400" : "ring-transparent", !ok && "cursor-not-allowed")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {v.posterUrl ? <img src={v.posterUrl} alt="" className={clsx("size-full object-cover", !ok && "opacity-40")} /> : <span className="block size-full bg-ink-800" />}
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-8">
                      <span className="line-clamp-2 text-[12px] text-white"><Tr>{v.caption || "Untitled"}</Tr></span>
                      {v.durationMs ? <span className="text-[11px] text-white/70">{duration(v.durationMs)}</span> : null}
                      {!ok && <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-gold-300"><Lock className="size-3" aria-hidden />{problems[0]}</span>}
                    </span>
                    {on && <span className="absolute top-2 end-2 grid size-7 place-items-center rounded-full bg-volt-400 text-ink-950"><Check className="size-4" aria-hidden /></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {c.products.length > 0 && (
        <section aria-labelledby="prod">
          <h2 id="prod" className="mb-3 font-display text-xl font-semibold"><Tr>{"2. Which product does it feature?"}</Tr>{" "}{c.entryRules.requireProductTag ? "" : <span className="text-sm font-normal text-ink-400"><Tr>{"(optional)"}</Tr></span>}</h2>
          <div className="flex flex-wrap gap-2">
            {c.products.map((p) => (
              <button key={p.id} type="button" aria-pressed={productId === p.id} onClick={() => setProductId(productId === p.id ? null : p.id)}
                className={clsx("rounded-full px-4 py-2 text-sm font-semibold ring-1", productId === p.id ? "bg-white text-ink-950 ring-white" : "text-ink-200 ring-white/15 hover:ring-white/40")}><bdi><Tr>{String(p.title ?? "")}</Tr></bdi></button>
            ))}
          </div>
        </section>
      )}

      {objective && (
        <section aria-labelledby="result" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
          <h2 id="result" className="mb-2 font-display text-xl font-semibold"><Tr>{"Your result"}</Tr></h2>
          <p className="mb-4 text-sm text-ink-300">{objective.metricLabel}: <Tr>{objective.direction === "lower" ? "lowest" : "highest"}</Tr>{" "}<Tr>{"verified value wins. Evidence needed:"}</Tr>{" "}{objective.evidenceHelp}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
            <Field label={`Your result${objective.unit ? ` (${objective.unit})` : ""}`}>{(p) => <Input {...p} type="number" min={0} step="any" value={claimed} onChange={(e) => setClaimed(e.target.value)} />}</Field>
            <Field label={tr("Describe your evidence")} hint={tr("Where in your video the sponsor can check it")}>{(p) => <Textarea {...p} value={evidence} maxLength={1000} onChange={(e) => setEvidence(e.target.value)} />}</Field>
          </div>
          <p className="mt-2 text-xs text-ink-400"><Tr>{"The sponsor verifies every result after entries close. Unverified results can't win."}</Tr></p>
        </section>
      )}

      <section aria-labelledby="confirm" className="rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <h2 id="confirm" className="mb-4 font-display text-xl font-semibold">{c.products.length ? "3" : "2"}<Tr>{". Confirm"}</Tr></h2>
        <div className="space-y-3">
          <Checkbox checked={accept} onChange={(e) => setAccept(e.target.checked)} label={<><Tr>{"I've read and accept the"}</Tr>{" "}<Link href={`/c/${c.id}`} className="font-semibold text-volt-400 underline"><Tr>{"official rules (v"}</Tr>{c.rulesVersion})</Link>.</>} />
          <Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)} label={tr("If I win, you may show my name, photo and entry video publicly. (If you leave this unticked, you'll be listed as “Winner”.)")} />
        </div>
        {error && <Alert kind="danger" className="mt-4">{error}</Alert>}
        <Button size="lg" className="mt-5 w-full sm:w-auto" disabled={!videoId || !accept || !objectiveOk} loading={busy} onClick={submit}><Tr>{"Submit entry"}</Tr></Button>
        <p className="mt-3 text-xs text-ink-400"><Tr>{"Eligibility (age, country, entry limit) and video rules are checked on our servers when you submit and again before prizes are awarded."}</Tr></p>
      </section>
    </div>
  );
}
