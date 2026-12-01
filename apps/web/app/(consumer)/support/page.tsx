import { SUPPORT_CATEGORIES, type SupportCategory } from "@vybe/domain";
import { LifeBuoy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "@/components/support/case-thread";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { getFlags, getT } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import type { SupportCaseSummary } from "@/lib/support-types";
import { NewCaseForm, type Linkable } from "./new-case";

export const metadata = { title: "Help & support" };

/** Help & Support: open a case, and see every case you've opened. `?new=order&product=<id>&title=…` pre-fills the form. */
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  await requireMe("/support");
  if (!(await getFlags()).support_center) notFound();
  const t = await getT();
  const [cases, linkable] = await Promise.all([
    serverApi<{ data: (SupportCaseSummary & { business: string | null })[] }>("/support/cases"),
    serverApi<{ prizes: Linkable[]; competitions: Linkable[] }>("/support/linkable"),
  ]);
  const category = SUPPORT_CATEGORIES.includes(sp.new as SupportCategory) ? (sp.new as SupportCategory) : undefined;
  const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  const presetLink: Linkable | undefined =
    uuid(sp.product) ? { type: "product", id: sp.product!, label: (sp.title ?? "This product").slice(0, 80) }
      : uuid(sp.ad) ? { type: "ad_campaign", id: sp.ad!, label: (sp.title ?? "This ad").slice(0, 80) }
        : uuid(sp.video) ? { type: "video", id: sp.video!, label: (sp.title ?? "This video").slice(0, 80) }
          : uuid(sp.live) ? { type: "live_event", id: sp.live!, label: (sp.title ?? "This live event").slice(0, 80) }
            : uuid(sp.prize) ? { type: "fulfillment_case", id: sp.prize!, label: (sp.title ?? "This prize").slice(0, 80) }
              : uuid(sp.competition) ? { type: "competition", id: sp.competition!, label: (sp.title ?? "This competition").slice(0, 80) }
                : uuid(sp.achievement) ? { type: "achievement", id: sp.achievement!, label: (sp.title ?? "This achievement").slice(0, 80) }
                  : uuid(sp.community) ? { type: "community", id: sp.community!, label: (sp.title ?? "This community").slice(0, 80) }
                    : undefined;

  return (
    <div className="mx-auto grid grid-cols-1 max-w-6xl gap-10 px-5 py-10 lg:grid-cols-[1fr_420px]">
      <section aria-labelledby="new-case">
        <h1 className="font-display text-3xl font-bold">{t("support.title")}</h1>
        <p className="mt-2 text-ink-300">{t("support.subtitle")}</p>
        <h2 id="new-case" className="mt-8 mb-4 font-display text-xl font-semibold">{t("support.new")}</h2>
        <NewCaseForm linkable={linkable} preset={{ category, link: presetLink }} />
      </section>
      <section aria-labelledby="my-cases">
        <h2 id="my-cases" className="mb-4 font-display text-xl font-semibold">{t("support.myCases")}</h2>
        {cases.data.length === 0 ? (
          <EmptyState tone="dark" icon={<LifeBuoy className="size-6" aria-hidden />} title={t("support.empty")}>{t("support.emptyHint")}</EmptyState>
        ) : (
          <ul className="space-y-2">
            {cases.data.map((c) => (
              <li key={c.id}>
                <Link href={`/support/${c.id}`} className="block rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10 transition hover:bg-white/[0.06]">
                  <span className="flex flex-wrap items-center gap-2 text-xs text-ink-300">
                    <span className="font-mono font-semibold">{c.reference}</span>
                    <StatusPill status={c.status} label={c.statusLabel} />
                  </span>
                  <span className="mt-1 block font-semibold text-white">{c.subject}</span>
                  <span className="mt-0.5 block text-xs text-ink-400">{c.categoryLabel}{c.business ? ` · ${c.business}` : ""} · <LocalTime iso={c.updatedAt} style="relative" /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
