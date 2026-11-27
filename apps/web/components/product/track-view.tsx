"use client";

import { useEffect } from "react";

/** Fire-and-forget view beacon (product page or business profile). Counted once per mount. */
export function TrackView({ url, body }: { url: string; body?: object }) {
  useEffect(() => {
    const t = setTimeout(() => {
      void fetch(url, {
        method: "POST", credentials: "same-origin", keepalive: true,
        headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}),
      }).catch(() => {});
    }, 800); // ignore instant bounces
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return null;
}
