export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w))
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function relativeTime(iso: string, now = Date.now(), locale = "en") {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

const AUDIT_LABELS: Record<string, string> = {
  "business.created": "created the business",
  "business.updated": "updated the business profile",
  "member.invited": "invited a team member",
  "member.updated": "changed a team member's role",
  "member.removed": "removed a team member",
  "member.left": "left the team",
  "member.invitation_accepted": "accepted an invitation",
  "member.invitation_declined": "declined an invitation",
  "competition.participant_limit_changed": "changed a competition's participant limit",
};

export function auditLabel(action: string) {
  return AUDIT_LABELS[action] ?? action.replace(/[._]/g, " ");
}

export function compact(n: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function duration(ms: number | null) {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
