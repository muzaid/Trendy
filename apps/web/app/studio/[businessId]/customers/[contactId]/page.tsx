import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { LocalTime } from "@/components/ui/local-time";
import { serverApi, ServerApiError } from "@/lib/server";
import type { TeamMember } from "@/lib/types";
import { loadWorkspace } from "@/lib/workspace";
import type { CrmContactDto } from "@/lib/x2-types";
import { ContactTools } from "./tools";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Customer" };

export interface ContactDetail {
  contact: CrmContactDto;
  notes: { id: string; body: string; author: string; authorId: string; createdAt: string }[];
  followUps: { id: string; note: string; dueAt: string; status: string; assignee: string; assignedTo: string; completedAt: string | null }[];
  activity: { kind: string; label: string; at: string; link: string }[];
  loyalty: { balance: number } | null;
  canManageData: boolean;
}

export default async function ContactPage({ params }: { params: Promise<{ businessId: string; contactId: string }> }) {
  const { businessId, contactId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(contactId)) notFound();
  await loadWorkspace(businessId);
  let d: ContactDetail;
  try {
    d = await serverApi<ContactDetail>(`/businesses/${businessId}/customers/${contactId}`);
  } catch (e) {
    if (e instanceof ServerApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
  const team = (await serverApi<{ data: TeamMember[] }>(`/businesses/${businessId}/members`)).data.filter((m) => m.status === "active" && m.permissions.includes("inbox.reply"));
  const c = d.contact;
  return (
    <>
      <Link href={`/studio/${businessId}/customers`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-950"><ArrowLeft className="size-4" aria-hidden /><Tr>{"All customers"}</Tr></Link>
      <PageHeader title={c.name} description={c.vybeUser ? `@${c.handle} on VYBE · contact details stay private to them` : [c.email, c.phone].filter(Boolean).join(" · ")} />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Panel title="Activity with your business">
            {d.activity.length === 0 ? <p className="text-sm text-ink-600"><Tr>{c.vybeUser ? "No messages, bookings or cases yet." : "Manual lead — no VYBE activity."}</Tr></p> : (
              <ul className="space-y-2 text-sm">
                {d.activity.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <Link href={a.link} className="text-ink-900 underline-offset-2 hover:underline"><Tr>{String(a.label ?? "")}</Tr></Link>
                    <span className="shrink-0 text-xs text-ink-600"><LocalTime iso={a.at} style="date" /></span>
                  </li>
                ))}
              </ul>
            )}
            {d.loyalty && <p className="mt-3 text-sm text-ink-700"><Tr>{"Loyalty balance:"}</Tr>{" "}<strong>{d.loyalty.balance}{" "}<Tr>{"points"}</Tr></strong></p>}
          </Panel>
          <ContactTools businessId={businessId} detail={d} team={team.map((m) => ({ id: m.userId, name: m.displayName, isYou: m.isYou }))} />
        </div>
        <aside>
          <Panel>
            <div className="flex items-center gap-3">
              <Avatar name={c.name} src={c.avatarUrl} size={48} />
              <div className="text-sm">
                <p className="font-semibold text-ink-950">{c.name}</p>
                <p className="text-ink-600"><Tr>{"Added from"}</Tr>{" "}{c.source} · <LocalTime iso={c.createdAt} style="date" /></p>
              </div>
            </div>
          </Panel>
        </aside>
      </div>
    </>
  );
}
