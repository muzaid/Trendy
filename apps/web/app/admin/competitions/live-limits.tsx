"use client";

import { Users } from "lucide-react";
import Link from "next/link";
import { Panel } from "@/components/studio/page-header";
import { ParticipantLimitEditor } from "@/components/competition/participant-limit-editor";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import type { QueueItem } from "./queue";

/** Scheduled and open competitions, with their participant limits. Staff can change a limit with a reason (audited). */
export function LiveLimits({ items }: { items: QueueItem[] }) {
  if (items.length === 0) return <EmptyState className="mt-6" icon={<Users className="size-6" aria-hidden />} title="No live competitions">Scheduled and open competitions appear here.</EmptyState>;
  return (
    <Panel className="mt-6">
      <ul className="divide-y divide-ink-100">
        {items.map((c) => (
          <li key={c.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-ink-900">
                <Link href={`/c/${c.id}`} className="hover:underline">{c.title}</Link>
                <Badge tone={c.status === "active" ? "success" : "neutral"}>{c.status === "active" ? "Open" : "Scheduled"}</Badge>
                {c.places?.full && <Badge tone="warning">Full</Badge>}
              </p>
              <p className="text-sm text-ink-500">{c.business.name} · closes <LocalTime iso={c.endAt} style="date" /></p>
            </div>
            <div className="text-sm">
              <ParticipantLimitEditor competitionId={c.id} limit={c.places?.limit ?? null} participants={c.participants} canEdit staff />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
