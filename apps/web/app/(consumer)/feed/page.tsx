import { FEED_TABS, type FeedTab } from "@vybe/domain";
import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FeedViewer } from "@/components/video/feed-viewer";
import { businessHome, getMe, serverApi, ServerApiError } from "@/lib/server";
import type { FeedPage } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Home" };

const TABS: { key: FeedTab | string; label: string; soon?: string; href?: string }[] = [
  { key: "for_you", label: "For You" },
  { key: "following", label: "Following" },
  { key: "trending", label: "Trending" },
  { key: "local", label: "Local" },
  { key: "deals", label: "Deals" },
  { key: "competitions", label: "Competitions" },
  { key: "live", label: "Live", href: "/live" },
];

export default async function FeedPageRoute({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tr = await getTr();
  const { tab: raw } = await searchParams;
  const tab: FeedTab = (FEED_TABS as readonly string[]).includes(raw ?? "") ? (raw as FeedTab) : "for_you";
  const me = await getMe().catch(() => null);
  if (me?.accountType === "business") redirect(businessHome(me));
  if (tab === "following" && !me) redirect("/login?next=/feed?tab=following");

  const endpoint = `/feed?tab=${tab}&limit=6`;
  let initial: FeedPage | null = null;
  let error: string | null = null;
  try {
    initial = await serverApi<FeedPage>(endpoint);
  } catch (e) {
    error = e instanceof ServerApiError ? e.message : "Couldn't load the feed";
  }

  return (
    <div className="relative h-[calc(100dvh-4rem-4.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-4rem)]">
      <nav aria-label={tr("Feed")} className="absolute inset-x-0 top-0 z-30 flex justify-center bg-gradient-to-b from-black/60 to-transparent px-3 pt-3 pb-6 md:pointer-events-none md:bg-none">
        <ul className="pointer-events-auto flex max-w-full gap-1 overflow-x-auto rounded-full bg-black/30 p-1 backdrop-blur-md [scrollbar-width:none] md:bg-white/5 md:ring-1 md:ring-white/10">
          {TABS.map((t) => (
            <li key={t.key} className="shrink-0">
              {t.soon ? (
                <span aria-disabled="true" title={`Arrives in ${t.soon}`} className="flex cursor-not-allowed items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-white/35">
                  <Tr>{String(t.label ?? "")}</Tr><span className="text-[9px] font-bold">{t.soon}</span>
                </span>
              ) : (
                <Link
                  href={t.href ?? `/feed?tab=${t.key}`}
                  aria-current={tab === t.key ? "page" : undefined}
                  className={clsx("block rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition", tab === t.key ? "bg-white text-ink-950" : "text-white/80 hover:text-white")}
                >
                  <Tr>{String(t.label ?? "")}</Tr>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <FeedViewer key={tab} endpoint={endpoint} initial={initial} initialError={error} emptyState={tab === "following" ? "following" : "default"} />
    </div>
  );
}
