import { Gift } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import type { MyReward } from "@/lib/fulfillment-types";
import { requireMe, serverApi } from "@/lib/server";
import { RewardsWallet } from "./wallet";

export const metadata: Metadata = { title: "Prize Vault" };

export default async function MyRewardsPage() {
  await requireMe("/me/rewards");
  const { data, account } = await serverApi<{ data: MyReward[]; account: { email: string; country: string } }>("/me/rewards");
  const open = data.filter((r) => !["closed", "expired", "cancelled"].includes(r.status));
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold">Prize Vault</h1>
      <p className="mt-2 max-w-2xl text-ink-300">
        Prizes and rewards you&apos;ve won, who issued them, and their rules. Claim before the deadline, track delivery, and tell us if something isn&apos;t right — VYBE reviews every report. Cash prizes also appear in your Earnings.
      </p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Gift className="size-6" aria-hidden />} title="Nothing won yet" action={<ButtonLink href="/competitions">Find a competition</ButtonLink>}>
          When you win a prize or earn a participant reward, it appears here to claim.
        </EmptyState>
      ) : (
        <RewardsWallet rewards={data} account={account} openCount={open.length} />
      )}
    </div>
  );
}
