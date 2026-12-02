import { ordinal } from "@vybe/domain";
import clsx from "clsx";
import { CheckCircle2, Clock3, Gift, Trophy, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { STATUS_LABEL, type MyEntry } from "@/lib/competition-types";
import { requireMe, serverApi } from "@/lib/server";
import { DisqualificationBox } from "./appeal";
import { Tr } from "@/components/i18n/tr";
import { ShareButton } from "@/components/share/share-button";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "My entries" };

const ENTRY: Record<string, { label: string; icon: typeof Clock3; cls: string }> = {
  submitted: { label: "Waiting for review", icon: Clock3, cls: "text-gold-400" },
  under_review: { label: "Being reviewed", icon: Clock3, cls: "text-gold-400" },
  accepted: { label: "Accepted", icon: CheckCircle2, cls: "text-success-500" },
  rejected: { label: "Not accepted", icon: XCircle, cls: "text-danger-500" },
  withdrawn: { label: "Withdrawn", icon: XCircle, cls: "text-ink-400" },
};

export default async function MyEntriesPage() {
  const tr = await getTr();
  await requireMe("/me/entries");
  const { data } = await serverApi<{ data: MyEntry[] }>("/me/entries");
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"My entries"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Every competition you've entered, its status and anything you've won."}</Tr></p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Trophy className="size-6" aria-hidden />} title={tr("No entries yet")} action={<ButtonLink href="/competitions"><Tr>{"Browse competitions"}</Tr></ButtonLink>}><Tr>{"Find a competition open in your country and enter with a video."}</Tr></EmptyState>
      ) : (
        <ul className="mt-8 space-y-4">
          {data.map((e) => {
            const s = ENTRY[e.status] ?? ENTRY.submitted!;
            const Icon = s.icon;
            return (
              <li key={e.id} className="flex gap-4 rounded-3xl bg-white/[0.03] p-4 ring-1 ring-white/10">
                <Link href={e.video ? `/v/${e.video.id}` : "#"} aria-label={`Watch your entry to ${e.competition.title}`} className="block h-32 w-20 shrink-0 overflow-hidden rounded-xl bg-ink-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {e.video?.posterUrl && <img src={e.video.posterUrl} alt="" className="size-full object-cover" />}
                </Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/me/entries/${e.id}`} className="font-display text-lg font-semibold hover:underline"><bdi>{e.competition.title}</bdi></Link>
                  <p className="text-sm text-ink-400"><bdi>{e.competition.business.name}</bdi> · <Tr>{String(STATUS_LABEL[e.competition.status] ?? "")}</Tr></p>
                  <p className={clsx("mt-2 flex items-center gap-1.5 text-sm font-semibold", s.cls)}><Icon className="size-4" aria-hidden /><Tr>{String(s.label ?? "")}</Tr></p>
                  {e.disqualification ? <DisqualificationBox entry={e} /> : e.rejectionReason && <p className="mt-1 text-sm text-ink-300"><Tr>{"Reason:"}</Tr>{" "}{e.rejectionReason}</p>}
                  {e.objective && <p className="mt-1 text-sm text-ink-300"><Tr>{"Your result:"}</Tr>{" "}{e.objective.claimedValue} · <Tr>{e.objective.status === "verified" ? `verified as ${e.objective.verifiedValue}` : e.objective.status === "rejected" ? `evidence not accepted${e.objective.note ? `: ${e.objective.note}` : ""}` : "waiting for the sponsor to verify"}</Tr></p>}
                  {e.rank && <p className="mt-1 text-sm text-ink-300"><Tr>{"Final position:"}</Tr>{" "}<Tr>{ordinal(e.rank)}</Tr></p>}
                  <Link href={`/me/entries/${e.id}`} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-volt-400 hover:underline"><Tr>{"See stats"}</Tr>{` · ${(e.video?.counts.views ?? 0).toLocaleString()} `}<Tr>{"views"}</Tr></Link>
                  {e.video && e.video.visibility === "public" && !["rejected", "withdrawn"].includes(e.status) && !e.disqualification && (
                    <ShareButton size="sm" className="mt-3" label={tr(e.video.competition?.votingOpen ? "Share: ask friends to vote" : "Share your entry")}
                      path={e.status === "accepted" ? `/c/${e.competition.id}/e/${e.id}` : `/v/${e.video.id}`}
                      title={e.competition.title}
                      text={e.video.competition?.votingOpen ? `${tr("I entered")} ${e.competition.title} ${tr("on VYBE. Tap to vote for my entry!")}` : `${tr("I entered")} ${e.competition.title} ${tr("on VYBE. Watch my entry!")}`}
                      image={e.video.posterUrl} videoId={e.video.id} />
                  )}
                  {e.awards.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {e.awards.map((a, i) => (
                        <li key={i} className={clsx("flex items-start gap-2 rounded-xl p-3 text-sm", a.kind === "prize" ? "bg-gold-400/10 ring-1 ring-gold-500/30" : "bg-volt-400/10 ring-1 ring-volt-400/30")}>
                          {a.kind === "prize" ? <Trophy className="mt-0.5 size-4 shrink-0 text-gold-400" aria-hidden /> : <Gift className="mt-0.5 size-4 shrink-0 text-volt-400" aria-hidden />}
                          <span>
                            <span className="font-semibold">{a.prize ? <><Tr>{a.prize.kind === "rank" ? `${ordinal(a.prize.rank ?? 0)} place` : a.prize.awardName ?? ""}</Tr>{": "}<bdi>{a.prize.title}</bdi></> : <bdi>{a.reward?.title}</bdi>}</span>
                            <Link href="/me/rewards" className="block text-xs text-ink-300 underline hover:text-white"><Tr>{"Claim and track it in your Prize Vault"}</Tr></Link>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
