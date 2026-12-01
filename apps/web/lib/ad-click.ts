/**
 * X5: the click id from a sponsored placement, kept for this visit only (session storage, this device).
 * It's passed to the merchant's checkout link so the store can report a purchase back to VYBE.
 */
const KEY = "vybe_adclick";
interface Stored { clickId: string; businessId: string; at: number }

export function rememberAdClick(clickId: string, businessId: string) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ clickId, businessId, at: Date.now() } satisfies Stored)); } catch { /* storage off */ }
}

export function adClickFor(businessId: string): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Stored | null;
    return s && s.businessId === businessId ? s.clickId : null;
  } catch { return null; }
}

/** Record a tap on a sponsored placement; returns where it leads and stores the click id if one was issued. */
export async function sponsoredTap(campaignId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/v1/ads/${campaignId}/click`, { method: "POST", credentials: "same-origin", keepalive: true });
    const r = (await res.json()) as { destination?: string | null; clickId?: string | null; businessId?: string };
    if (r.clickId && r.businessId) rememberAdClick(r.clickId, r.businessId);
    return r.destination ?? null;
  } catch { return null; }
}
