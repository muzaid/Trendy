import { Gift } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import type { MyReward } from "@/lib/fulfillment-types";
import { requireMe, serverApi } from "@/lib/server";
import { RewardsWallet } from "./wallet";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Prize Vault" };

export default async function MyRewardsPage() {
  const tr = await getTr();
  await requireMe("/me/rewards");
  const { data, account } = await serverApi<{ data: MyReward[]; account: { email: string; country: string } }>("/me/rewards");
  const open = data.filter((r) => !["closed", "expired", "cancelled"].includes(r.status));
  return (
    <div className="mx-auto max-w-4xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Prize Vault"}</Tr></h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Prizes and rewards you've won, who issued them, and their rules. Claim before the deadline, track delivery, and tell us if something isn't right — VYBE reviews every report. Cash prizes also appear in your Earnings."}</Tr></p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<Gift className="size-6" aria-hidden />} title={tr("Nothing won yet")} action={<ButtonLink href="/competitions"><Tr>{"Find a competition"}</Tr></ButtonLink>}><Tr>{"When you win a prize or earn a participant reward, it appears here to claim."}</Tr></EmptyState>
      ) : (
        <RewardsWallet rewards={data} account={account} openCount={open.length} />
      )}
    </div>
  );
}
