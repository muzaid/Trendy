import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { requireMe, serverApi } from "@/lib/server";
import type { Category, Country } from "@/lib/types";
import { OnboardingWizard } from "./wizard";
import { AccountTypeSwitch } from "@/components/account/account-type-switch";

export const metadata: Metadata = { title: "Create a business" };

export default async function NewBusinessPage() {
  const me = await requireMe("/studio/new");
  const [{ data: categories }, { data: countries }] = await Promise.all([
    serverApi<{ data: Category[] }>("/categories"),
    serverApi<{ data: Country[] }>("/countries"),
  ]);
  return (
    <div className="theme-light min-h-dvh">
      <header className="border-b border-ink-100 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link href="/me" aria-label="Back to your profile"><Logo tone="light" /></Link>
          <Link href={me.memberships.length ? "/studio" : "/me"} className="text-sm font-medium text-ink-500 hover:text-ink-900">Cancel</Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-5 py-10 sm:py-14">
        {me.competitionEligibleByAge && me.accountType === "personal" ? (
          <div className="mx-auto max-w-xl">
            <h1 className="font-display text-3xl font-bold">Businesses are run from business accounts</h1>
            <p className="mt-2 mb-6 text-ink-500">Personal accounts enter competitions; business accounts run them. Switch this account, or sign up again with a separate business account.</p>
            <AccountTypeSwitch current="personal" tone="light" after="/studio/new" />
            <p className="mt-4 text-sm text-ink-500">Prefer to keep this account personal? <Link href="/signup?type=business" className="font-semibold underline">Create a separate business account</Link> (log out first).</p>
          </div>
        ) : me.competitionEligibleByAge ? (
          <OnboardingWizard categories={categories} countries={countries} defaultCountry={me.country} />
        ) : (
          <EmptyState icon={<ShieldAlert className="size-6" aria-hidden />} title="Business accounts are for adults" action={<ButtonLink href="/me" variant="outline-light">Back to your profile</ButtonLink>}>
            Local rules require business owners to be 18 or older. You can still follow businesses and enjoy VYBE.
          </EmptyState>
        )}
      </main>
    </div>
  );
}
