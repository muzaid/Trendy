"use client";

import { useEffect, useState } from "react";
import { useFormatLocale } from "@/components/i18n/provider";
import { relativeTime } from "@/lib/format";

type Style = "datetime" | "date" | "relative";

const format = (iso: string, style: Style, loc: string) =>
  style === "relative" ? relativeTime(iso, Date.now(), loc)
    : style === "date" ? new Date(iso).toLocaleDateString(loc, { dateStyle: "medium" })
      : new Date(iso).toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" });

/**
 * Renders a timestamp in the viewer's own locale and time zone.
 * The server renders a neutral UTC string; the client replaces it after hydration (no mismatch).
 */
export function LocalTime({ iso, style = "datetime", className }: { iso: string; style?: Style; className?: string }) {
  const loc = useFormatLocale();
  const [text, setText] = useState(() => {
    const d = new Date(iso);
    return style === "relative" ? d.toISOString().slice(0, 10) : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  });
  useEffect(() => {
    setText(format(iso, style, loc));
    if (style !== "relative") return;
    const t = setInterval(() => setText(format(iso, style, loc)), 60_000);
    return () => clearInterval(t);
  }, [iso, style, loc]);
  return <time dateTime={iso} className={className} suppressHydrationWarning title={new Date(iso).toISOString()}>{text}</time>;
}
