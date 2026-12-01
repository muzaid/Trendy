import clsx from "clsx";
import { AlertTriangle, BadgeCheck, Circle, FileImage, Truck } from "lucide-react";
import { LocalTime } from "@/components/ui/local-time";
import { EVENT_LABEL, type CaseEvent } from "@/lib/fulfillment-types";
import { Tr } from "@/components/i18n/tr";

const ACTOR: Record<string, string> = { winner: "Winner", business: "Sponsor", provider: "Carrier", staff: "VYBE", system: "VYBE" };

/** Append-only case history. Shows who did what — provider and winner events are the verified ones. */
export function Timeline({ events, tone = "dark" }: { events: CaseEvent[]; tone?: "dark" | "light" }) {
  return (
    <ol className="relative space-y-3 ps-6">
      <span aria-hidden className={clsx("absolute top-1 bottom-1 start-[7px] w-px", tone === "dark" ? "bg-white/10" : "bg-ink-200")} />
      {events.map((e, i) => {
        const verified = e.type === "carrier_delivered" || e.type === "confirm_receipt" || e.type === "resolve";
        const problem = e.type === "dispute" || e.type === "overdue" || e.type === "expire";
        const Icon = verified ? BadgeCheck : problem ? AlertTriangle : e.type === "ship" || e.type === "carrier_update" ? Truck : Circle;
        const note = typeof e.metadata?.note === "string" ? e.metadata.note : null;
        const extra = e.type === "ship" && typeof e.metadata?.carrier === "string" ? e.metadata.carrier : e.type === "carrier_update" && typeof e.metadata?.carrierStatus === "string" ? String(e.metadata.carrierStatus).replace(/_/g, " ") : e.type === "resolve" && typeof e.metadata?.outcome === "string" ? String(e.metadata.outcome).replace(/_/g, " ") : null;
        return (
          <li key={i} className="relative">
            <Icon aria-hidden className={clsx("absolute top-0.5 -start-6 size-[15px] rounded-full",
              tone === "dark" ? "bg-ink-900" : "bg-white",
              verified ? "text-success-500" : problem ? "text-warning-500" : tone === "dark" ? "text-ink-400" : "text-ink-400")} />
            <p className={clsx("text-sm font-medium", tone === "dark" ? "text-ink-100" : "text-ink-800")}>
              {EVENT_LABEL[e.type] ?? e.type}
              {extra && <span className="font-normal opacity-70"> · {extra}</span>}
            </p>
            <p className={clsx("text-xs", tone === "dark" ? "text-ink-400" : "text-ink-500")}>
              {ACTOR[e.actorType] ?? e.actorType} · <LocalTime iso={e.at} />
            </p>
            {note && <p className={clsx("mt-1 text-xs", tone === "dark" ? "text-ink-300" : "text-ink-600")}>&ldquo;{note}&rdquo;</p>}
            {e.evidenceUrl && (
              <a href={e.evidenceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold underline">
                <FileImage className="size-3.5" aria-hidden />{" "}<Tr>{"View evidence"}</Tr></a>
            )}
          </li>
        );
      })}
    </ol>
  );
}
