"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin/moderation", label: "Moderation" },
  { href: "/admin/appeals", label: "Appeals" },
  { href: "/admin/verification", label: "Verification" },
  { href: "/admin/support", label: "Support" },
  { href: "/admin/ads", label: "Ads review" },
  { href: "/admin/competitions", label: "Competitions" },
  { href: "/admin/competition-reviews", label: "Votes & appeals" },
  { href: "/admin/achievements", label: "Achievements" },
  { href: "/admin/fulfillment", label: "Prize fulfilment" },
  { href: "/admin/policies", label: "Country policy" },
  { href: "/admin/flags", label: "Feature flags" },
  { href: "/admin/layout", label: "Layout" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav className="flex flex-wrap gap-1 text-sm whitespace-nowrap" aria-label="Admin">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? "page" : undefined}
          className={clsx("rounded-full px-3 py-1.5 font-semibold", path.startsWith(i.href) ? "bg-white/15" : "hover:bg-white/10")}>{i.label}</Link>
      ))}
    </nav>
  );
}
