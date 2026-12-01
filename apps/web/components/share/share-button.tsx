"use client";

import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { shareLink } from "@/lib/share";
import { useTr } from "@/components/i18n/provider";

export function ShareButton({ path, title, text, label = "Share", variant = "secondary", className, onShared }: {
  path: string; title: string; text: string; label?: string; variant?: "primary" | "secondary"; className?: string; onShared?: () => void;
}) {
  const tr = useTr();
  const toast = useToast();
  return (
    <Button type="button" variant={variant} className={className} icon={<Share2 className="size-4" aria-hidden />}
      onClick={async () => {
        const r = await shareLink({ path, title, text });
        if (r === "copied") toast("success", tr("Link copied. Paste it in WhatsApp, Instagram or anywhere."));
        if (r === "failed") toast("error", tr("Couldn't share the link"));
        if (r !== "failed" && r !== "dismissed") onShared?.();
      }}>
      {label}
    </Button>
  );
}
