import { ROLE_LABELS } from "@vybe/domain";
import { ArrowRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { VerificationBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { requireMe } from "@/lib/server";

export const metadata: Metadata = { title: "Business Studio" };

export default async function StudioIndex() {
  const me = await requireMe("/studio");
  if (me.memberships.length === 0) redirect("/studio/new");
  if (me.memberships.length === 1) redirect(`/studio/${me.memberships[0]!.business.id}`);
  return (
    <div className="theme-light min-h-dvh">
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <Link href="/me" aria-label="Back to your profile"><Logo tone="light" /></Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl px-5 py-12">
        <h1 className="font-display text-3xl font-bold">Choose a workspace</h1>
        <p className="mt-2 text-ink-500">You&apos;re a member of {me.memberships.length} businesses.</p>
        <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {me.memberships.map((m) => (
            <li key={m.memberId}>
              <Link href={`/studio/${m.business.id}`} className="group flex items-center gap-4 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-100 transition hover:ring-ink-300">
                <Avatar name={m.business.name} src={m.business.logoUrl} size={52} square />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{m.business.name}</p>
                  <p className="text-sm text-ink-500">{ROLE_LABELS[m.role]}</p>
                  <div className="mt-2"><VerificationBadge status={m.business.verificationStatus} /></div>
                </div>
                <ArrowRight className="size-5 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-ink-900" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
        {me.competitionEligibleByAge && (
          <ButtonLink href="/studio/new" variant="outline-light" className="mt-6" icon={<Plus className="size-4" aria-hidden />}>Create another business</ButtonLink>
        )}
      </main>
    </div>
  );
}
