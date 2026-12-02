"use client";

import clsx from "clsx";
import { Compass, Home, LifeBuoy, MessageCircle, PlusSquare, Trophy, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { useT } from "@/components/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { LayoutItem } from "@vybe/domain";
import { LogoutButton } from "./logout-button";
import { NotificationBell } from "./notification-bell";

type NavKey = LayoutItem<"primaryNav">;
type Item = { label: MessageKey; icon: typeof Home; href: string | null; soon: string | null };

/** Primary consumer navigation. Admins set the order (Admin → Layout); items for features not yet built are disabled. */
const ITEMS: Record<NavKey, Item> = {
  home: { label: "nav.home", icon: Home, href: "/feed", soon: null },
  discover: { label: "nav.discover", icon: Compass, href: "/discover", soon: null },
  competitions: { label: "nav.compete", icon: Trophy, href: "/competitions", soon: null },
  create: { label: "nav.create", icon: PlusSquare, href: "/create", soon: null },
  profile: { label: "nav.profile", icon: UserRound, href: "/me", soon: null },
};

/** Business accounts get no consumer tabs: their home is Studio, where they run their own competitions. */
export function ConsumerNav({ hasStudio, signedIn, business = false, order }: { hasStudio: boolean; signedIn: boolean; business?: boolean; order: NavKey[] }) {
  const items = business ? [] : order.map((k) => ITEMS[k]);
  const path = usePathname();
  const t = useT();
  const isActive = (href: string | null) => !!href && (path === href || path.startsWith(`${href}/`));
  return (
    <>
      <header className="sticky top-0 z-30 bg-ink-950/80 shadow-[0_1px_0_rgb(255_255_255/0.05)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href={business ? "/studio" : signedIn ? "/feed" : "/"}><Logo /><span className="sr-only"> — {t("a11y.home")}</span></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label={t("nav.primary")}>
            {items.map((it) => <NavItem key={it.label} item={it} active={isActive(it.href)} layout="row" />)}
          </nav>
          {signedIn ? (
            <span className="flex items-center gap-2">
            <Link href="/support" aria-label={t("nav.support")} className="hidden size-10 place-items-center rounded-full text-ink-100 hover:bg-white/10 sm:grid"><LifeBuoy className="size-5" aria-hidden /></Link>
            <Link href="/inbox" aria-label={t("nav.inbox")} className="grid size-10 place-items-center rounded-full text-ink-100 hover:bg-white/10"><MessageCircle className="size-5" aria-hidden /></Link>
            <NotificationBell />
            <LogoutButton iconOnly />
            <Link href="/studio" className={business ? "rounded-full bg-volt-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-volt-300" : "rounded-full bg-white/5 px-4 py-2 text-sm font-semibold text-ink-100 ring-1 ring-white/10 hover:bg-white/10"}>
              {hasStudio || business ? t("nav.studio") : t("nav.forBusiness")}
            </Link>
            </span>
          ) : (
            <span className="flex gap-2">
              <Link href="/login" className="rounded-full px-4 py-2 text-sm font-semibold text-ink-100 hover:bg-white/5">{t("nav.login")}</Link>
              <Link href="/signup" className="rounded-full bg-volt-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-volt-300">{t("nav.signup")}</Link>
            </span>
          )}
        </div>
      </header>
      {!business && <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-ink-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label={t("nav.primary")}>
        <div className="grid h-[4.5rem] grid-cols-5">
          {items.map((it) => <NavItem key={it.label} item={it} active={isActive(it.href)} layout="tab" />)}
        </div>
      </nav>}
    </>
  );
}

function NavItem({ item, active, layout }: { item: Item; active: boolean; layout: "row" | "tab" }) {
  const Icon = item.icon;
  const t = useT();
  const cls = clsx(
    layout === "row" ? "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium" : "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
    active ? "text-volt-400" : "text-ink-300",
  );
  if (!item.href) {
    return (
      <span className={clsx(cls, "cursor-not-allowed opacity-40")} aria-disabled="true" title={item.soon ?? undefined}>
        <Icon className="size-5" aria-hidden />
        <span>{t(item.label)}</span>
        <span className="sr-only"> — {item.soon}</span>
      </span>
    );
  }
  return (
    <Link href={item.href} className={clsx(cls, "hover:text-white")} aria-current={active ? "page" : undefined}>
      <Icon className={clsx("size-5", item.label === "nav.create" && "text-volt-400")} aria-hidden />
      <span>{t(item.label)}</span>
    </Link>
  );
}
