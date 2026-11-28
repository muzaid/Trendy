"use client";

import clsx from "clsx";
import { Compass, Home, MessageCircle, PlusSquare, Trophy, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { NotificationBell } from "./notification-bell";

/** Primary consumer navigation. Items for features not yet built are disabled with the milestone that delivers them. */
const ITEMS: { label: string; icon: typeof Home; href: string | null; soon: string | null }[] = [
  { label: "Home", icon: Home, href: "/feed", soon: null },
  { label: "Discover", icon: Compass, href: "/discover", soon: null },
  { label: "Create", icon: PlusSquare, href: "/create", soon: null },
  { label: "Compete", icon: Trophy, href: "/competitions", soon: null },
  { label: "Profile", icon: UserRound, href: "/me", soon: null },
];

export function ConsumerNav({ hasStudio, signedIn }: { hasStudio: boolean; signedIn: boolean }) {
  const path = usePathname();
  const isActive = (href: string | null) => !!href && (path === href || path.startsWith(`${href}/`));
  return (
    <>
      <header className="sticky top-0 z-30 bg-ink-950/80 shadow-[0_1px_0_rgb(255_255_255/0.05)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href={signedIn ? "/feed" : "/"}><Logo /><span className="sr-only"> — home</span></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {ITEMS.map((it) => <NavItem key={it.label} item={it} active={isActive(it.href)} layout="row" />)}
          </nav>
          {signedIn ? (
            <span className="flex items-center gap-2">
            <Link href="/inbox" aria-label="Inbox" className="grid size-10 place-items-center rounded-full text-ink-100 hover:bg-white/10"><MessageCircle className="size-5" aria-hidden /></Link>
            <NotificationBell />
            <Link href="/studio" className="rounded-full bg-white/5 px-4 py-2 text-sm font-semibold text-ink-100 ring-1 ring-white/10 hover:bg-white/10">
              {hasStudio ? "Business Studio" : "For business"}
            </Link>
            </span>
          ) : (
            <span className="flex gap-2">
              <Link href="/login" className="rounded-full px-4 py-2 text-sm font-semibold text-ink-100 hover:bg-white/5">Log in</Link>
              <Link href="/signup" className="rounded-full bg-volt-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-volt-300">Sign up</Link>
            </span>
          )}
        </div>
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-ink-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="Primary">
        <div className="grid h-[4.5rem] grid-cols-5">
          {ITEMS.map((it) => <NavItem key={it.label} item={it} active={isActive(it.href)} layout="tab" />)}
        </div>
      </nav>
    </>
  );
}

function NavItem({ item, active, layout }: { item: (typeof ITEMS)[number]; active: boolean; layout: "row" | "tab" }) {
  const Icon = item.icon;
  const cls = clsx(
    layout === "row" ? "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium" : "flex flex-col items-center justify-center gap-1 text-[11px] font-medium",
    active ? "text-volt-400" : "text-ink-300",
  );
  if (!item.href) {
    return (
      <span className={clsx(cls, "cursor-not-allowed opacity-40")} aria-disabled="true" title={item.soon ?? undefined}>
        <Icon className="size-5" aria-hidden />
        <span>{item.label}</span>
        <span className="sr-only"> — {item.soon}</span>
      </span>
    );
  }
  return (
    <Link href={item.href} className={clsx(cls, "hover:text-white")} aria-current={active ? "page" : undefined}>
      <Icon className={clsx("size-5", item.label === "Create" && "text-volt-400")} aria-hidden />
      <span>{item.label}</span>
    </Link>
  );
}
