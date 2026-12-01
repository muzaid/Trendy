"use client";

import { useEffect } from "react";

/**
 * Keeps the app at a fixed scale on phones, like a native app: blocks pinch-zoom (iOS Safari ignores
 * `user-scalable=no`, so its gesture events are cancelled here) and double-tap zoom (CSS `touch-action` in globals.css).
 */
export function NoZoom() {
  useEffect(() => {
    const cancel = (e: Event) => e.preventDefault();
    const pinch = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    const opts = { passive: false } as const;
    document.addEventListener("gesturestart", cancel, opts);
    document.addEventListener("gesturechange", cancel, opts);
    document.addEventListener("touchmove", pinch, opts);
    return () => {
      document.removeEventListener("gesturestart", cancel);
      document.removeEventListener("gesturechange", cancel);
      document.removeEventListener("touchmove", pinch);
    };
  }, []);
  return null;
}
