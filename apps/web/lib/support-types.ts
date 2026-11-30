export type SupportAction = "reply" | "request_info" | "escalate" | "resolve" | "reopen" | "close";

export interface SupportCaseSummary {
  id: string; reference: string; category: string; categoryLabel: string; subject: string;
  status: string; statusLabel: string; responsibility: "business" | "platform"; priority: number;
  respondBy: string | null; overdue: boolean; assignedTo: string | null; createdAt: string; updatedAt: string;
  business?: string | null; opener?: string;
}

export interface SupportEvent {
  id: string; side: "user" | "business" | "staff" | "system"; kind: string; body: string | null; internal: boolean; at: string;
  author: string; fromStatus: string | null; toStatus: string | null; evidenceUrl: string | null;
}

export interface SupportCaseDetail {
  id: string; reference: string; category: string; categoryLabel: string; subject: string;
  status: string; statusLabel: string; responsibility: "business" | "platform"; responsibilityNote: string;
  business: { id: string; name: string; slug: string } | null;
  link: { type: string; id: string } | null;
  respondBy: string | null; escalatedAt: string | null; resolution: string | null; resolvedAt: string | null; createdAt: string; updatedAt: string;
  viewerSide: "customer" | "business" | "staff";
  actions: SupportAction[];
  events: SupportEvent[];
}
