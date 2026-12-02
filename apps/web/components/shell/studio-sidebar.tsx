"use client";

import { ROLE_LABELS, type BusinessRole } from "@vybe/domain";
import clsx from "clsx";
import {
  Activity, UsersRound, ShoppingCart, BadgeCheck, BadgeDollarSign, BarChart3, CalendarDays, Contact, Gauge, Handshake, Heart, IdCard, Link2, Building2, CircleDashed, ChevronsUpDown, Clapperboard, CreditCard, Gift, Inbox, LayoutDashboard, LifeBuoy, Megaphone, Menu, Package, Radio, Trophy, Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { Dialog } from "@/components/ui/dialog";
import { useFlag, useT } from "@/components/i18n/provider";
import type { MessageKey } from "@/lib/i18n";
import type { FeatureFlagKey } from "@vybe/domain";
import { NotificationBell } from "./notification-bell";
import { Tr } from "@/components/i18n/tr";
import { LogoutButton } from "./logout-button";
import { useTr } from "@/components/i18n/provider";

interface Item { label: MessageKey; icon: typeof Activity; href?: string; milestone?: string; flag?: FeatureFlagKey }

const GROUPS: { title: MessageKey; items: Item[] }[] = [
  {
    title: "studio.group.workspace",
    items: [
      { label: "studio.overview", icon: LayoutDashboard, href: "" },
      { label: "studio.profile", icon: Building2, href: "/profile" },
      { label: "studio.verification", icon: BadgeCheck, href: "/verification", flag: "verification_levels" },
      { label: "studio.passport", icon: IdCard, href: "/passport", flag: "business_passport" },
      { label: "studio.growth", icon: Gauge, href: "/growth", flag: "growth_score" },
      { label: "studio.team", icon: Users, href: "/team" },
      { label: "studio.activity", icon: Activity, href: "/activity" },
    ],
  },
  {
    title: "studio.group.grow",
    items: [
      { label: "studio.content", icon: Clapperboard, href: "/content" },
      { label: "studio.stories", icon: CircleDashed, href: "/stories" },
      { label: "studio.products", icon: Package, href: "/products" },
      { label: "studio.analytics", icon: BarChart3, href: "/analytics" },
      { label: "studio.competitions", icon: Trophy, href: "/competitions" },
      { label: "studio.fulfillment", icon: Gift, href: "/fulfillment" },
      { label: "studio.ads", icon: BadgeDollarSign, href: "/ads" },
      { label: "studio.conversions", icon: ShoppingCart, href: "/conversions", flag: "conversion_tracking" },
      { label: "studio.loyalty", icon: Heart, href: "/loyalty", flag: "loyalty" },
      { label: "studio.creators", icon: Handshake, href: "/creators", flag: "creators" },
      { label: "studio.affiliates", icon: Link2, href: "/affiliates", flag: "affiliates" },
    ],
  },
  {
    title: "studio.group.engage",
    items: [
      { label: "studio.broadcasts", icon: Megaphone, href: "/broadcasts" },
      { label: "studio.communities", icon: UsersRound, href: "/communities", flag: "communities" },
      { label: "studio.inbox", icon: Inbox, href: "/inbox" },
      { label: "studio.customers", icon: Contact, href: "/customers", flag: "crm" },
      { label: "studio.bookings", icon: CalendarDays, href: "/bookings", flag: "bookings" },
      { label: "studio.support", icon: LifeBuoy, href: "/support", flag: "support_center" },
      { label: "studio.live", icon: Radio, href: "/live" },
      { label: "studio.billing", icon: CreditCard, href: "/billing" },
    ],
  },
];

export function StudioSidebar({ businessId, name, logoUrl, role, multi }: { businessId: string; name: string; logoUrl: string | null; role: BusinessRole; multi: boolean }) {
  const tr = useTr();
  const path = usePathname();
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  // Close the menu after navigating (also covers back/forward).
  useEffect(() => { setMenuOpen(false); }, [path]);
  const flagOn = {
    support_center: useFlag("support_center"), verification_levels: useFlag("verification_levels"), business_passport: useFlag("business_passport"),
    growth_score: useFlag("growth_score"), loyalty: useFlag("loyalty"), crm: useFlag("crm"), bookings: useFlag("bookings"),
    creators: useFlag("creators"), affiliates: useFlag("affiliates"), communities: useFlag("communities"), conversion_tracking: useFlag("conversion_tracking"),
  } as Partial<Record<FeatureFlagKey, boolean>>;
  const visible = (it: Item) => !it.flag || flagOn[it.flag];
  const base = `/studio/${businessId}`;

  const link = (it: Item) => {
    const Icon = it.icon;
    if (it.href === undefined) {
      return (
        <span
          key={it.label}
          aria-disabled="true"
          title={`Arrives in ${it.milestone}`}
          className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink-500"
        >
          <Icon className="size-[18px]" aria-hidden />
          <span className="flex-1">{t(it.label)}</span>
          <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-bold text-ink-400">{it.milestone}</span>
          <span className="sr-only">{" "}<Tr>{"(not yet available)"}</Tr></span>
        </span>
      );
    }
    const href = `${base}${it.href}`;
    const active = isActive(it);
    return (
      <Link
        key={it.label}
        href={href}
        aria-current={active ? "page" : undefined}
        className={clsx(
          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
          active ? "bg-volt-400 text-ink-950" : "text-ink-200 hover:bg-white/5 hover:text-white",
        )}
      >
        <Icon className="size-[18px]" aria-hidden />
        {t(it.label)}
      </Link>
    );
  };

  const isActive = (it: Item) => it.href !== undefined && (it.href === "" ? path === base : path.startsWith(`${base}${it.href}`));
  const current = GROUPS.flatMap((g) => g.items).find(isActive);

  const switcher = (
    <Link href="/studio" className={clsx("flex items-center gap-3 rounded-2xl bg-white/[0.04] p-3 ring-1 ring-white/10", multi ? "hover:bg-white/[0.07]" : "pointer-events-none")} aria-label={tr(multi ? "Switch business" : undefined)}>
      <Avatar name={name} src={logoUrl} size={36} square />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">{name}</span>
        <span className="block text-xs text-ink-400"><Tr>{String(ROLE_LABELS[role] ?? "")}</Tr></span>
      </span>
      {multi && <ChevronsUpDown className="size-4 text-ink-400" aria-hidden />}
    </Link>
  );

  const nav = (className: string) => (
    <nav className={className} aria-label={tr("Studio")}>
      {GROUPS.map((g) => (
        <div key={g.title}>
          <p className="px-3 pb-2 text-[11px] font-bold tracking-[0.15em] text-ink-500 uppercase">{t(g.title)}</p>
          <div className="space-y-0.5">{g.items.filter(visible).map((it) => link(it))}</div>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <aside className="theme-dark sticky top-0 hidden h-dvh w-72 shrink-0 flex-col bg-ink-950 p-4 text-ink-100 lg:flex">
        <div className="flex items-center justify-between">
          <Link href="/me" className="flex items-center gap-2.5 px-2 py-2" aria-label={tr("VYBE Studio — back to your profile")}>
            <LogoMark size={28} />
            <span className="font-display text-base font-extrabold"><Tr>{"VYBE"}</Tr>{" "}<span className="text-[10px] font-bold tracking-[0.2em] text-volt-400 uppercase"><Tr>{"Studio"}</Tr></span></span>
          </Link>
          <NotificationBell />
          <LogoutButton iconOnly />
        </div>
        <div className="mt-4">{switcher}</div>
        {nav("mt-6 flex-1 space-y-6 overflow-y-auto")}
        <LogoutButton className="mt-4 w-full justify-start text-ink-300 hover:text-white" />
      </aside>

      <div className="theme-dark sticky top-0 z-20 bg-ink-950 text-ink-100 lg:hidden">
        <div className="flex items-center gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={tr("Open Studio menu")}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className="grid size-11 shrink-0 place-items-center rounded-xl text-ink-100 hover:bg-white/5"
          >
            <Menu className="size-6" aria-hidden />
          </button>
          <Link href="/me" className="shrink-0" aria-label={tr("VYBE Studio — back to your profile")}><LogoMark size={28} /></Link>
          <span className="min-w-0 flex-1 ps-1">
            <span className="block truncate text-sm font-semibold">{name}</span>
            {current && <span className="block truncate text-xs text-ink-400">{t(current.label)}</span>}
          </span>
          <NotificationBell />
          <LogoutButton iconOnly />
        </div>
      </div>

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title={tr("Studio menu")} variant="drawer" className="lg:hidden">
        <div className="p-4">
          {switcher}
          <div onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setMenuOpen(false); }}>{nav("mt-6 space-y-6")}</div>
          <LogoutButton className="mt-6 w-full justify-start text-ink-300 hover:text-white" />
        </div>
      </Dialog>
    </>
  );
}
