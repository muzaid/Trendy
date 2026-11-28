"use client";

import { ROLE_LABELS, type BusinessRole } from "@vybe/domain";
import clsx from "clsx";
import {
  Activity, BadgeDollarSign, BarChart3, Building2, CircleDashed, ChevronsUpDown, Clapperboard, CreditCard, Gift, Inbox, LayoutDashboard, Megaphone, Package, Radio, Trophy, Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { NotificationBell } from "./notification-bell";

interface Item { label: string; icon: typeof Activity; href?: string; milestone?: string }

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Workspace",
    items: [
      { label: "Overview", icon: LayoutDashboard, href: "" },
      { label: "Business profile", icon: Building2, href: "/profile" },
      { label: "Team & roles", icon: Users, href: "/team" },
      { label: "Activity log", icon: Activity, href: "/activity" },
    ],
  },
  {
    title: "Grow",
    items: [
      { label: "Content", icon: Clapperboard, href: "/content" },
      { label: "Stories", icon: CircleDashed, href: "/stories" },
      { label: "Products", icon: Package, href: "/products" },
      { label: "Analytics", icon: BarChart3, href: "/analytics" },
      { label: "Competitions", icon: Trophy, href: "/competitions" },
      { label: "Prize fulfillment", icon: Gift, href: "/fulfillment" },
      { label: "Ads", icon: BadgeDollarSign, href: "/ads" },
    ],
  },
  {
    title: "Engage",
    items: [
      { label: "Audience & broadcasts", icon: Megaphone, href: "/broadcasts" },
      { label: "Inbox", icon: Inbox, href: "/inbox" },
      { label: "Live events", icon: Radio, href: "/live" },
      { label: "Billing", icon: CreditCard, milestone: "M8" },
    ],
  },
];

export function StudioSidebar({ businessId, name, logoUrl, role, multi }: { businessId: string; name: string; logoUrl: string | null; role: BusinessRole; multi: boolean }) {
  const path = usePathname();
  const base = `/studio/${businessId}`;

  const link = (it: Item, compact = false) => {
    const Icon = it.icon;
    if (it.href === undefined) {
      return (
        <span
          key={it.label}
          aria-disabled="true"
          title={`Arrives in ${it.milestone}`}
          className={clsx("flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink-500", compact && "shrink-0")}
        >
          <Icon className="size-[18px]" aria-hidden />
          <span className="flex-1">{it.label}</span>
          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-bold text-ink-400">{it.milestone}</span>
          <span className="sr-only"> (not yet available)</span>
        </span>
      );
    }
    const href = `${base}${it.href}`;
    const active = it.href === "" ? path === base : path.startsWith(href);
    return (
      <Link
        key={it.label}
        href={href}
        aria-current={active ? "page" : undefined}
        className={clsx(
          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
          active ? "bg-volt-400 text-ink-950" : "text-ink-200 hover:bg-white/5 hover:text-white",
          compact && "shrink-0",
        )}
      >
        <Icon className="size-[18px]" aria-hidden />
        {it.label}
      </Link>
    );
  };

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col bg-ink-950 p-4 text-ink-100 lg:flex">
        <div className="flex items-center justify-between">
          <Link href="/me" className="flex items-center gap-2.5 px-2 py-2" aria-label="VYBE — back to your profile">
            <LogoMark size={28} />
            <span className="font-display text-base font-extrabold">VYBE <span className="text-[10px] font-bold tracking-[0.2em] text-volt-400 uppercase">Studio</span></span>
          </Link>
          <NotificationBell />
        </div>
        <Link href="/studio" className={clsx("mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10", multi ? "hover:bg-white/[0.07]" : "pointer-events-none")} aria-label={multi ? "Switch business" : undefined}>
          <Avatar name={name} src={logoUrl} size={36} square />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-white">{name}</span>
            <span className="block text-xs text-ink-400">{ROLE_LABELS[role]}</span>
          </span>
          {multi && <ChevronsUpDown className="size-4 text-ink-400" aria-hidden />}
        </Link>
        <nav className="mt-6 flex-1 space-y-6 overflow-y-auto" aria-label="Studio">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <p className="px-3 pb-2 text-[11px] font-bold tracking-[0.15em] text-ink-500 uppercase">{g.title}</p>
              <div className="space-y-0.5">{g.items.map((it) => link(it))}</div>
            </div>
          ))}
        </nav>
        <p className="px-3 pt-4 text-[11px] leading-relaxed text-ink-500">Billing arrives in Milestone 8.</p>
      </aside>

      <div className="sticky top-0 z-20 bg-ink-950 text-ink-100 lg:hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <Link href="/me" aria-label="VYBE — back to your profile"><LogoMark size={28} /></Link>
          <Link href="/studio" className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</Link>
          <NotificationBell />
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3" aria-label="Studio">
          {[...GROUPS[0]!.items, ...GROUPS[1]!.items, ...GROUPS[2]!.items.filter((i) => i.href !== undefined)].map((it) => link(it, true))}
        </nav>
      </div>
    </>
  );
}
