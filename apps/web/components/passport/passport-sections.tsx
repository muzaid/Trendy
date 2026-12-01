import { Award, Flag, Star, Trophy } from "lucide-react";
import Link from "next/link";
import type { PassportDto, ReviewDto } from "@/lib/x2-types";
import { ReportReviewButton } from "./report-review";
import { Tr } from "@/components/i18n/tr";
import { getFormatLocale } from "@/lib/i18n/server";

export function StarRow({ n, size = "size-4" }: { n: number; size?: string }) {
  return (
    <span role="img" aria-label={`${n} out of 5 stars`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`${size} ${i <= Math.round(n) ? "fill-gold-400 text-gold-400" : "text-ink-500"}`} aria-hidden />)}
    </span>
  );
}

export async function ReviewItem({ r, signedIn }: { r: ReviewDto; signedIn: boolean }) {
  const loc = await getFormatLocale();
  return (
    <li className="py-4">
      <p className="flex flex-wrap items-center gap-2 text-sm"><StarRow n={r.rating} /><span className="font-semibold text-white"><bdi>{r.author.name}</bdi></span>
        <span className="rounded-full bg-success-500/15 px-2 py-0.5 text-[11px] font-semibold text-success-500">{r.verified}</span>
        <span className="text-xs text-ink-400">{new Date(r.createdAt).toLocaleDateString(loc, { month: "short", year: "numeric" })}</span></p>
      {r.body && <p className="mt-1 text-sm text-ink-200"><bdi>{r.body}</bdi></p>}
      {r.businessReply && <p className="mt-2 rounded-xl bg-white/[0.04] p-3 text-sm text-ink-200"><span className="font-semibold text-white"><Tr>{"Reply from the business:"}</Tr></span> {r.businessReply}</p>}
      {signedIn && <ReportReviewButton reviewId={r.id} />}
    </li>
  );
}

/** Business Passport sections shown on the public profile (the business chooses which; verification is always shown elsewhere). */
export async function PassportSections({ p, slug, signedIn }: { p: PassportDto; slug: string; signedIn: boolean }) {
  const loc = await getFormatLocale();
  const s = p.sections;
  return (
    <>
      {s.reviews && (
        <section aria-labelledby="pp-reviews" className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
          <h2 id="pp-reviews" className="font-display text-lg font-semibold"><Tr>{"Customer reviews"}</Tr></h2>
          {s.reviews.count === 0 ? <p className="mt-2 text-sm text-ink-300"><Tr>{"No reviews yet. Only customers with a completed booking or a used reward can review."}</Tr></p> : (
            <>
              <p className="mt-2 flex items-center gap-2"><span className="font-display text-3xl font-bold">{s.reviews.average}</span><StarRow n={s.reviews.average ?? 0} size="size-5" /><span className="text-sm text-ink-300">{s.reviews.count}{" "}<Tr>{"verified review"}</Tr>{s.reviews.count > 1 ? "s" : ""}</span></p>
              <ul className="divide-y divide-white/10">{s.reviews.latest.map((r) => <ReviewItem key={r.id} r={r} signedIn={signedIn} />)}</ul>
              <Link href={`/b/${slug}?tab=reviews`} className="text-sm font-semibold text-volt-400 hover:underline"><Tr>{"All reviews"}</Tr></Link>
            </>
          )}
        </section>
      )}
      {(s.awards || s.milestones) && (
        <section aria-labelledby="pp-track" className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
          <h2 id="pp-track" className="font-display text-lg font-semibold"><Tr>{"Track record"}</Tr></h2>
          {s.awards && (
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl bg-white/[0.03] p-3"><dt className="flex items-center gap-1.5 text-ink-300"><Trophy className="size-4" aria-hidden /><Tr>{"Competitions run"}</Tr></dt><dd className="font-display text-2xl font-bold">{s.awards.competitionsFinished}</dd></div>
              <div className="rounded-2xl bg-white/[0.03] p-3"><dt className="flex items-center gap-1.5 text-ink-300"><Award className="size-4" aria-hidden /><Tr>{"Prizes awarded"}</Tr></dt><dd className="font-display text-2xl font-bold">{s.awards.prizesAwarded}</dd></div>
            </dl>
          )}
          {s.milestones && (
            <ol className="mt-4 space-y-2 text-sm">
              {s.milestones.map((m) => (
                <li key={m.key} className="flex items-center gap-2 text-ink-200"><Flag className="size-4 text-volt-400" aria-hidden /><Tr>{String(m.label ?? "")}</Tr>{m.at && <span className="text-ink-400">· {new Date(m.at).toLocaleDateString(loc, { month: "long", year: "numeric" })}</span>}</li>
              ))}
            </ol>
          )}
        </section>
      )}
      {s.campaigns && s.campaigns.length > 0 && (
        <section aria-labelledby="pp-campaigns" className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
          <h2 id="pp-campaigns" className="font-display text-lg font-semibold"><Tr>{"Past competitions"}</Tr></h2>
          <ul className="mt-3 space-y-2 text-sm">
            {s.campaigns.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3"><Link href={`/c/${c.id}`} className="font-semibold text-white hover:underline"><bdi><Tr>{String(c.title ?? "")}</Tr></bdi></Link><span className="text-ink-400">{c.entries}{" "}<Tr>{"entries"}</Tr></span></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
