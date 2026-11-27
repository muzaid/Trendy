"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

export function LogoutButton({ variant = "ghost", className }: { variant?: "ghost" | "secondary" | "outline-light"; className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant={variant}
      size="sm"
      className={className}
      loading={loading}
      icon={<LogOut className="size-4" aria-hidden />}
      onClick={async () => {
        setLoading(true);
        try {
          await api("/auth/logout", { method: "POST" });
          router.replace("/");
          router.refresh();
        } catch {
          toast("error", "Could not log out — check your connection");
          setLoading(false);
        }
      }}
    >
      Log out
    </Button>
  );
}
