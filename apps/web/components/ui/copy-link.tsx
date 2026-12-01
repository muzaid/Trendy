"use client";

import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { useEffect, useState } from "react";

/** Shows a site-relative path as a full link and copies it. */
export function CopyLink({ path, label = "Copy link" }: { path: string; label?: string }) {
  const [url, setUrl] = useState(path);
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(`${window.location.origin}${path}`), [path]);
  return (
    <span className="inline-flex items-center gap-2">
      <code className="rounded-lg bg-white/[0.06] px-2 py-1 text-xs">{url}</code>
      <button type="button" aria-label={label} onClick={async () => { if (await copyText(url)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } else window.prompt("Copy this link", url); }}
        className="rounded-full p-1.5 text-ink-300 hover:bg-white/10 hover:text-white">
        {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </button>
    </span>
  );
}
