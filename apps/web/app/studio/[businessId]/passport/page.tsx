import { PASSPORT_SECTION_INFO, PASSPORT_SECTIONS } from "@vybe/domain";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/studio/page-header";
import { getFlags } from "@/lib/i18n/server";
import { serverApi } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import type { PassportDto, ReviewSummary } from "@/lib/x2-types";
import { ReviewReplies, SectionToggles } from "./tools";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Passport & reviews" };

export interface ManagedReview { id: string; rating: number; body: string; status: "visible" | "held"; author: string; createdAt: string; businessReply: string | null; verified: string }

export default async function PassportPage({ params }: { params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const ws = await loadWorkspace(businessId);
  const flags = await getFlags();
  if (!flags.business_passport) notFound();
  const passport = await serverApi<PassportDto>(`/businesses/${ws.business.slug}/passport`);
  const perms = ws.membership.permissions;
  const canEdit = perms.includes("business.profile.edit");
  const canReply = perms.includes("inbox.reply") || canEdit;
  const reviews = flags.reviews && canReply ? await serverApi<{ data: ManagedReview[]; summary: ReviewSummary }>(`/businesses/${businessId}/reviews/manage`) : null;
  return (
    <>
      <PageHeader
        title="Passport & reviews"
        description="Your Business Passport is the trust page customers see on your profile: verification, reviews, competitions, milestones and your loyalty program. Choose what's shown."
        actions={<Link href={`/b/${ws.business.slug}?tab=about`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-700 underline-offset-2 hover:underline"><Tr>{"View public page"}</Tr>{" "}<ExternalLink className="size-4" aria-hidden /></Link>}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_1fr]">
        <div className="space-y-6">
          <Panel title="Sections">
            <SectionToggles businessId={businessId} hidden={passport.hidden ?? []} canEdit={canEdit}
              sections={PASSPORT_SECTIONS.map((s) => ({ key: s, ...PASSPORT_SECTION_INFO[s] }))} />
          </Panel>
          <Panel title="Corrections & closing">
            <p className="text-sm text-ink-700"><Tr>{"Something wrong in your verified details, awards or reviews? Ask VYBE to correct it. You can also ask to close your business account."}</Tr></p>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <Link href="/support?new=account" className="rounded-full px-3.5 py-1.5 font-semibold text-ink-800 ring-1 ring-ink-200 hover:bg-ink-50"><Tr>{"Request a correction"}</Tr></Link>
              <Link href="/support?new=account" className="rounded-full px-3.5 py-1.5 font-semibold text-danger-500 ring-1 ring-ink-200 hover:bg-ink-50"><Tr>{"Request account closure"}</Tr></Link>
            </div>
          </Panel>
        </div>
        <Panel title={reviews ? `${tr("Reviews")} (${reviews.summary.count}${reviews.summary.average ? ` · ${reviews.summary.average}★` : ""})` : "Reviews"}>
          {!flags.reviews ? <p className="text-sm text-ink-600"><Tr>{"Reviews aren't switched on yet."}</Tr></p>
            : !reviews ? <p className="text-sm text-ink-600"><Tr>{"Your role can't reply to reviews."}</Tr></p>
              : <ReviewReplies reviews={reviews.data} />}
          <p className="mt-4 text-xs text-ink-600"><Tr>{"Only customers with a completed booking or a used loyalty reward can review. You can't remove reviews, but you can reply, and anyone can report a review that breaks the rules."}</Tr></p>
        </Panel>
      </div>
    </>
  );
}
