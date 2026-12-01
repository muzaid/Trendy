import type { Metadata } from "next";
import { requireMe, serverApi } from "@/lib/server";
import { AppealsList, type EnforcementItem } from "./list";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Account status & appeals" };

export default async function AppealsPage() {
  await requireMe("/me/appeals");
  const r = await serverApi<{ data: EnforcementItem[]; strikes: number }>("/me/enforcement");
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Account status & appeals"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Decisions VYBE Trust & Safety made about your content, account or businesses you manage. You can appeal each decision once, within 30 days — a different reviewer looks at it."}</Tr></p>
      <AppealsList items={r.data} strikes={r.strikes} />
    </div>
  );
}
