"use client";

import { SHARE_CHANNELS } from "@vybe/domain";
import { useEffect } from "react";

/**
 * Counts a visit that came through a shared link (utm_medium=share), by platform, so creators see which shares bring
 * people in. Once per video per browser session; nothing about the visitor is sent.
 */
export function ShareVisit({ videoId }: { videoId: string }) {
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const source = p.get("utm_source");
    if (p.get("utm_medium") !== "share" || !source || !(SHARE_CHANNELS as readonly string[]).includes(source)) return;
    const key = `vybe.visit.${videoId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    void fetch(`/api/v1/videos/${videoId}/visits`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel: source }) }).catch(() => {});
  }, [videoId]);
  return null;
}
