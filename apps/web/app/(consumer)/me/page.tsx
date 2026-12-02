import { getCountry } from "@vybe/domain";
import { ROLE_LABELS } from "@vybe/domain";
import { ArrowUpRight, Bookmark, Building2, Clapperboard, Lock, MapPin, Plus, Settings, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LogoutButton } from "@/components/shell/logout-button";
import { Avatar } from "@/components/ui/avatar";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { requireMe, serverApi } from "@/lib/server";
import type { Category, Invitation, VideoDto } from "@/lib/types";
import { VideoTile } from "@/components/video/video-tile";
import { Invitations } from "./invitations";
import { ResendVerification } from "./settings/security";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";
import { CountryList, CountryName } from "@/components/i18n/country";

export const metadata: Metadata = { title: "Your profile" };

export default async function MePage() {
  const tr = await getTr();
  const me = await requireMe("/me");
  const [{ data: invitations }, { data: categories }, saved, mine] = await Promise.all([
    serverApi<{ data: Invitation[] }>("/me/invitations"),
    serverApi<{ data: Category[] }>("/categories"),
    serverApi<{ data: VideoDto[] }>("/me/saved"),
    serverApi<{ data: (VideoDto & { moderationStatus: string })[] }>("/me/videos"),
  ]);
  const country = getCountry(me.country);
  const interestNames = me.profile.interests.map((s) => categories.find((c) => c.slug === s)?.name ?? s);

  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      {!me.emailVerified && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gold-400/10 px-4 py-3 text-sm ring-1 ring-gold-500/30" role="status">
          <span className="text-ink-100"><Tr>{"Confirm"}</Tr>{" "}<strong>{me.email}</strong>{" "}<Tr>{"to get prize, message and security emails."}</Tr></span>
          <ResendVerification compact />
        </div>
      )}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-ink-800 to-ink-900 p-6 ring-1 ring-white/10 sm:p-10">
        <div className="absolute -top-24 -end-24 size-72 rounded-full bg-volt-400/10 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center">
          <Avatar name={me.profile.displayName} src={me.profile.avatarUrl} size={96} />
          <div className="flex-1">
            <h1 className="font-display text-3xl font-bold sm:text-4xl"><bdi>{me.profile.displayName}</bdi></h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-300">
              <span>@{me.profile.handle}</span>
              <span className="flex items-center gap-1"><MapPin className="size-4" aria-hidden />{country?.name ?? me.country}</span>
              {me.profile.privateAccount && <span className="flex items-center gap-1"><Lock className="size-4" aria-hidden /><Tr>{"Private"}</Tr></span>}
            </p>
            {me.profile.bio && <p className="mt-3 max-w-2xl leading-relaxed text-ink-200"><bdi>{me.profile.bio}</bdi></p>}
            {interestNames.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label={tr("Interests")}>
                {interestNames.map((n) => <li key={n}><Badge tone="dark"><Tr>{n}</Tr></Badge></li>)}
              </ul>
            )}
          </div>
          <div className="flex gap-2 sm:flex-col">
            <ButtonLink href="/me/settings" variant="secondary" size="sm" icon={<Settings className="size-4" aria-hidden />}><Tr>{"Edit profile"}</Tr></ButtonLink>
            <LogoutButton variant="secondary" />
          </div>
        </div>
      </section>

      {invitations.length > 0 && <Invitations invitations={invitations} />}

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="biz-h" className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
          <div className="flex items-center justify-between">
            <h2 id="biz-h" className="font-display text-xl font-semibold"><Tr>{"Your businesses"}</Tr></h2>
            {me.competitionEligibleByAge && me.memberships.length > 0 && (
              <ButtonLink href="/studio/new" size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />}><Tr>{"New"}</Tr></ButtonLink>
            )}
          </div>
          {me.memberships.length === 0 ? (
            <EmptyState
              tone="dark"
              className="mt-5"
              icon={<Building2 className="size-6" aria-hidden />}
              title={tr("Bring your business to VYBE")}
              action={
                me.competitionEligibleByAge ? (
                  <ButtonLink href="/studio/new"><Tr>{"Create a business profile"}</Tr></ButtonLink>
                ) : (
                  <p className="text-sm text-ink-400"><Tr>{"Business accounts are available to adults (18+) in your country."}</Tr></p>
                )
              }
            ><Tr>{"Publish videos, showcase products and run competitions from your Business Studio."}</Tr></EmptyState>
          ) : (
            <ul className="mt-5 space-y-2">
              {me.memberships.map((m) => (
                <li key={m.memberId}>
                  <Link href={`/studio/${m.business.id}`} className="group flex items-center gap-4 rounded-2xl p-3 ring-1 ring-transparent transition hover:bg-white/[0.04] hover:ring-white/10">
                    <Avatar name={m.business.name} src={m.business.logoUrl} size={48} square />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-semibold"><bdi>{m.business.name}</bdi><VerificationBadge status={m.business.verificationStatus} compact /></p>
                      <p className="text-sm text-ink-400"><Tr>{String(ROLE_LABELS[m.role] ?? "")}</Tr> · <CountryName code={m.business.country} /></p>
                    </div>
                    {m.business.status === "suspended" && <Badge tone="danger"><Tr>{"Suspended"}</Tr></Badge>}
                    <ArrowUpRight className="size-5 text-ink-500 transition group-hover:text-volt-400" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="comp-h" className="rounded-3xl bg-white/[0.02] p-6 ring-1 ring-white/10">
          <h2 id="comp-h" className="font-display text-xl font-semibold"><Tr>{"Competitions & rewards"}</Tr></h2>
          <div className="mt-5 flex items-start gap-4 rounded-2xl bg-gold-400/10 p-4 ring-1 ring-gold-500/20">
            <Trophy className="mt-0.5 size-6 shrink-0 text-gold-400" aria-hidden />
            <div>
              <p className="font-semibold"><Tr>{me.competitionEligibleByAge ? "You can enter competitions" : "Competitions unlock at 18"}</Tr></p>
              <p className="mt-1 text-sm text-ink-300">
                <Tr>{me.competitionEligibleByAge
                  ? "Each competition also checks its own country, age and entry rules before you enter."
                  : `Local rules in ${country?.name} require participants to be ${country?.minCompetitionAge} or older.`}</Tr>
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2"><ButtonLink href="/me/rewards" size="sm" variant="gold"><Tr>{"Prize Vault"}</Tr></ButtonLink><ButtonLink href="/me/entries" size="sm" variant="secondary"><Tr>{"My entries"}</Tr></ButtonLink><ButtonLink href="/me/achievements" size="sm" variant="secondary"><Tr>{"Achievements"}</Tr></ButtonLink><ButtonLink href="/me/judging" size="sm" variant="secondary"><Tr>{"Judging"}</Tr></ButtonLink><ButtonLink href="/competitions" size="sm" variant="ghost" className="text-ink-200"><Tr>{"Browse competitions"}</Tr></ButtonLink></div>
          <div className="mt-2 flex flex-wrap gap-2"><ButtonLink href="/me/bookings" size="sm" variant="secondary"><Tr>{"My bookings"}</Tr></ButtonLink><ButtonLink href="/me/loyalty" size="sm" variant="secondary"><Tr>{"Loyalty cards"}</Tr></ButtonLink><ButtonLink href="/me/creator" size="sm" variant="secondary"><Tr>{"Creator hub"}</Tr></ButtonLink><ButtonLink href="/me/earnings" size="sm" variant="secondary"><Tr>{"Earnings"}</Tr></ButtonLink><ButtonLink href="/communities?mine=1" size="sm" variant="secondary"><Tr>{"Communities"}</Tr></ButtonLink><ButtonLink href="/chains" size="sm" variant="secondary"><Tr>{"Challenge Chains"}</Tr></ButtonLink><ButtonLink href="/me/settings/feed" size="sm" variant="ghost" className="text-ink-200"><Tr>{"Your feed"}</Tr></ButtonLink><ButtonLink href="/support" size="sm" variant="ghost" className="text-ink-200"><Tr>{"Help & support"}</Tr></ButtonLink></div>
          <p className="mt-3 text-xs text-ink-400"><Tr>{"Claim prizes, track delivery and choose how you appear in the"}</Tr>{" "}<a href="/winners" className="underline hover:text-white"><Tr>{"Winners Center"}</Tr></a>.</p>
        </section>
      </div>

      <section aria-labelledby="mine-h" className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="mine-h" className="font-display text-xl font-semibold"><Tr>{"Your videos"}</Tr></h2>
          <ButtonLink href="/create" size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />}><Tr>{"Create"}</Tr></ButtonLink>
        </div>
        {mine.data.length === 0 ? (
          <EmptyState tone="dark" icon={<Clapperboard className="size-6" aria-hidden />} title={tr("You haven't posted yet")} action={<ButtonLink href="/create"><Tr>{"Post your first video"}</Tr></ButtonLink>}><Tr>{"Share a review, a tip, or your entry for a future competition."}</Tr></EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {mine.data.map((v) => (
              <div key={v.id} className="relative">
                <VideoTile video={v} showAuthor={false} />
                {(v.status !== "published" || v.moderationStatus !== "approved" || v.visibility !== "public") && (
                  <span className="absolute top-2 start-2 rounded-md bg-ink-950/80 px-1.5 py-0.5 text-[10px] font-bold text-gold-300 uppercase">
                    <Tr>{v.status !== "published" ? v.status : v.moderationStatus !== "approved" ? "In review" : v.visibility}</Tr>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="saved-h" className="mt-10">
        <h2 id="saved-h" className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><Bookmark className="size-5 text-gold-400" aria-hidden /><Tr>{"Saved"}</Tr></h2>
        {saved.data.length === 0 ? (
          <EmptyState tone="dark" icon={<Bookmark className="size-6" aria-hidden />} title={tr("Nothing saved yet")} action={<ButtonLink href="/feed" variant="secondary"><Tr>{"Browse the feed"}</Tr></ButtonLink>}><Tr>{"Tap the bookmark on any video to keep it here. Only you can see your saved videos."}</Tr></EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{saved.data.map((v) => <VideoTile key={v.id} video={v} />)}</div>
        )}
      </section>
    </div>
  );
}
