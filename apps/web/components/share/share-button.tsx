"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { Tr } from "@/components/i18n/tr";
import { Button } from "@/components/ui/button";
import { ShareSheet } from "./share-sheet";

/** A share button that opens the share sheet (every platform, several at once, QR code). */
export function ShareButton({ path, title, text, label = "Share", variant = "secondary", size, className, image, videoId, kit }: {
  path: string; title: string; text: string; label?: string; variant?: "primary" | "secondary" | "outline-light" | "ghost"; size?: "sm" | "md" | "lg";
  className?: string; image?: string | null; videoId?: string; kit?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} icon={<Share2 className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        <Tr>{label}</Tr>
      </Button>
      {open && <ShareSheet open onClose={() => setOpen(false)} target={{ path, title, text, image, videoId }} kit={kit} />}
    </>
  );
}
