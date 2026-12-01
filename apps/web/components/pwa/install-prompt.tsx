"use client";

import { Share, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { registerServiceWorker } from "@/lib/push";

interface BeforeInstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

const DISMISS_KEY = "vybe.install.dismissedAt";
const SNOOZE_MS = 14 * 24 * 3600_000;

/** "Add VYBE to your Home Screen": Android/desktop use the browser's install prompt; iPhone gets the two-step how-to. */
export function InstallPrompt() {
  const [evt, setEvt] = useState<BeforeInstallPrompt | null>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    void registerServiceWorker();
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const dismissed = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    if (standalone || Date.now() - dismissed < SNOOZE_MS || window.innerWidth >= 768) return;
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as BeforeInstallPrompt); setShow(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    // iPhone Safari has no install event: show the how-to after a little browsing.
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    const t = isIos ? setTimeout(() => { setIos(true); setShow(true); }, 20_000) : undefined;
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); if (t) clearTimeout(t); };
  }, []);

  if (!show) return null;
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, String(Date.now())); setShow(false); };

  return (
    <div role="dialog" aria-label="Install VYBE" className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex items-start gap-3 rounded-2xl bg-ink-900/95 p-4 shadow-card ring-1 ring-white/15 backdrop-blur-xl md:hidden">
      <LogoMark size={40} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">Get the VYBE app</p>
        {ios ? (
          <p className="mt-0.5 text-ink-300">Tap <Share className="inline size-4 align-text-bottom" aria-label="Share" /> then <strong className="text-white">Add to Home Screen</strong>. It opens full-screen and can send you notifications.</p>
        ) : (
          <p className="mt-0.5 text-ink-300">Full-screen, one tap from your home screen, with notifications for votes and prizes.</p>
        )}
        {evt && (
          <Button size="sm" className="mt-3" onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setShow(false); else dismiss(); }}>Install</Button>
        )}
      </div>
      <button type="button" onClick={dismiss} aria-label="Not now" className="rounded-full p-1 text-ink-300 hover:bg-white/10 hover:text-white"><X className="size-5" aria-hidden /></button>
    </div>
  );
}
