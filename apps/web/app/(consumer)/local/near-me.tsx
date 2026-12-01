"use client";

import { nearestCity } from "@vybe/domain";
import { LocateFixed } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Tr } from "@/components/i18n/tr";

/** Uses the browser's location only to pick the nearest city from the list. The coordinates never leave the device. */
export function NearMe({ radius }: { radius: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  if (typeof navigator !== "undefined" && !("geolocation" in navigator)) return null;
  return (
    <span className="flex items-center gap-2">
      <button type="button" className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/10"
        onClick={() => {
          setMsg("Finding the nearest city…");
          navigator.geolocation.getCurrentPosition(
            (p) => { const c = nearestCity({ lat: p.coords.latitude, lng: p.coords.longitude }); setMsg(null); router.push(`/local?city=${c.id}&radius=${radius}`); },
            () => setMsg("Location wasn't shared — choose a city instead."),
            { maximumAge: 600_000, timeout: 10_000 },
          );
        }}>
        <LocateFixed className="size-4" aria-hidden /><Tr>{"Near me"}</Tr></button>
      {msg && <span className="text-xs text-ink-300" role="status">{msg}</span>}
    </span>
  );
}
