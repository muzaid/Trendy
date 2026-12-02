"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/** Log out of this device. `iconOnly` is the compact version for top bars (the label stays for screen readers and as a tooltip). */
export function LogoutButton({ variant = "ghost", className, iconOnly = false }: { variant?: "ghost" | "secondary" | "outline-light"; className?: string; iconOnly?: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  async function logOut() {
    setLoading(true);
    try {
      await api("/auth/logout", { method: "POST" });
      router.replace("/");
      router.refresh();
    } catch {
      toast("error", tr("Could not log out — check your connection"));
      setLoading(false);
    }
  }
  if (iconOnly) {
    return (
      <button type="button" onClick={() => void logOut()} disabled={loading} aria-label={tr("Log out")} title={tr("Log out")}
        className={className ?? "grid size-10 place-items-center rounded-full text-ink-100 hover:bg-white/10 disabled:opacity-50"}>
        <LogOut className="size-5" aria-hidden />
      </button>
    );
  }
  return (
    <Button
      variant={variant}
      size="sm"
      className={className}
      loading={loading}
      icon={<LogOut className="size-4" aria-hidden />}
      onClick={() => void logOut()}
    ><Tr>{"Log out"}</Tr></Button>
  );
}
