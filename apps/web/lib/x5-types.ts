/** Expansion X5 response shapes: campaign builder, conversions report and live shopping. */

export interface BuilderGoal {
  key: "views" | "profile_visits" | "product_traffic" | "competition_entries" | "conversions";
  label: string; help: string; destination: "profile" | "product" | "competition";
  ctas: { key: string; label: string }[];
  available: boolean; unavailableReason: string | null;
}
export interface BuilderData {
  eligibility: { verified: boolean; restrictedCategory: boolean; active: boolean };
  goals: BuilderGoal[];
  products: { id: string; title: string; kind: "product" | "service"; price: { min: number; max: number } | null; currency: string; imageUrl: string | null; hasCheckout: boolean }[];
  competitions: { id: string; title: string; status: string }[];
  interests: { slug: string; name: string }[];
  cpm: Record<string, number>;
  postbackKey: boolean;
  history: { impressions: number; clicks: number; conversions: number };
  billing: string;
}
export interface CampaignEstimate {
  impressionsMax: number; audience: string; audienceTooSmall: boolean; mayUnderdeliver: boolean; activeDays: number;
  clicks: { low: number; high: number } | null; clicksBasis: string;
  conversions: { low: number; high: number } | null; conversionsBasis: string;
  note: string;
}
export interface CampaignSchedule { days: number[]; startHour: number; endHour: number; timeZone: string }

export interface CampaignMetrics { ctr: number | null; conversionRate: number | null; costPerClickMinor: number | null; costPerConversionMinor: number | null; returnOnSpend: number | null }
export interface ConversionsReport {
  days: number; note: string; postbackKey: boolean;
  totals: { currency: string; adPurchases: number; adValueMinor: number; adRefundsMinor: number; affiliatePurchases: number; affiliateValueMinor: number; affiliateRefundsMinor: number; commissionMinor: number }[];
  daily: { day: string; adPurchases: number; affiliatePurchases: number }[];
  campaigns: {
    id: string; name: string; objective: string; status: string; currency: string; tracksConversions: boolean;
    impressions: number; clicks: number; conversions: number; conversionValueMinor: number; spentMinor: number; metrics: CampaignMetrics;
    window: { impressions: number; clicks: number; spentMinor: number; conversions: number; valueMinor: number };
  }[];
}

export interface LivePin { productId: string; pinnedAt: string | null; available: boolean; disclosure: string }
export interface LiveHealth {
  status: string;
  provider: { name: string; mock: boolean; state: string; bitrateKbps: number | null; framerate: number | null; issues: string[]; measuredAt: string | null };
  room: { viewersNow: number; peakViewers: number; chatLast5Min: number; removedLast5Min: number; lastCaptionAt: string | null; pins: number; slowModeSeconds: number };
  checkedAt: string;
}
export interface LiveSummary {
  event: { id: string; title: string; status: string; broadcastLabel: string; startedAt: string | null; endedAt: string | null; replayEnabled: boolean; replayAvailable: boolean };
  durationMinutes: number | null; peakViewers: number; uniqueViewers: number; chatMessages: number; removedMessages: number; captions: number;
  products: { productId: string; title: string; tapsLive: number; tapsReplay: number; pinnedMinutes: number }[];
  note: string;
}
export interface LiveReplay {
  id: string; title: string; description: string; broadcastLabel: string;
  business: { name: string; slug: string; verified: boolean };
  startedAt: string; endedAt: string; durationSeconds: number; ageRestricted: boolean;
  playbackUrl: string | null; simulated: boolean; captionsUrl: string | null; disclosures: string[];
  products: import("./types").ProductDto[]; availableUntil: string;
  pins: { productId: string; from: number; to: number | null }[];
  chat: { id: string; body: string; author: string; at: number }[];
}
