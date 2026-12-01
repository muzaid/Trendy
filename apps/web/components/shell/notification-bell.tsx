"use client";

import clsx from "clsx";
import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useTr } from "@/components/i18n/provider";

/** Unread notification count. Polls gently (in-app only — push & email arrive with notification preferences in M6). */
export function NotificationBell({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  const tr = useTr();
  const [count, setCount] = useState(0);
  const path = usePathname();
  useEffect(() => {
    let live = true;
    const load = () => api<{ count: number }>("/me/notifications/unread-count").then((r) => { if (live) setCount(r.count); }).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    return () => { live = false; clearInterval(t); };
  }, [path]);
  return (
    <Link
      href="/notifications"
      aria-label={tr(count ? `Notifications, ${count} unread` : "Notifications")}
      className={clsx("relative grid size-10 place-items-center rounded-full", tone === "dark" ? "text-ink-100 hover:bg-white/10" : "text-ink-600 hover:bg-ink-100", className)}
    >
      <Bell className="size-5" aria-hidden />
      {count > 0 && (
        <span aria-hidden className="absolute top-1 end-1 grid min-w-[18px] place-items-center rounded-full bg-volt-400 px-1 text-[10px] leading-[18px] font-bold text-ink-950">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
