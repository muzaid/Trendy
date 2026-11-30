"use client";

import { Info } from "lucide-react";
import { useEffect, useState } from "react";

const KEY = "vybe_aff";
interface Stored { code: string; businessId: string; at: number }

/** Remember an affiliate code for this business for the rest of the visit (session only, never shared with others). */
export function rememberAffiliate(code: string, businessId: string) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), businessId, at: Date.now() } satisfies Stored)); } catch { /* storage off */ }
}
export function affiliateFor(businessId: string): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Stored | null;
    return s && s.businessId === businessId ? s.code : null;
  } catch { return null; }
}

/** Shown on pages reached through a creator's affiliate link, so the earning relationship is visible. */
export function AffiliateNotice({ code, businessId, businessName }: { code: string | null; businessId: string; businessName: string }) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (code && /^[A-Z0-9-]{4,24}$/i.test(code)) rememberAffiliate(code, businessId);
    setActive(affiliateFor(businessId));
  }, [code, businessId]);
  if (!active) return null;
  return (
    <p className="mb-4 flex items-start gap-2 rounded-2xl bg-gold-400/10 px-4 py-3 text-sm text-ink-100 ring-1 ring-gold-400/30">
      <Info className="mt-0.5 size-4 shrink-0 text-gold-400" aria-hidden />
      <span><strong>Affiliate link.</strong> You came here through a creator&apos;s link ({active}). If you buy from {businessName}, the creator may earn a commission. It doesn&apos;t change your price.</span>
    </p>
  );
}
