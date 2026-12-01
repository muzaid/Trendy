import clsx from "clsx";
import { BadgeCheck, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { LocalTime } from "@/components/ui/local-time";
import { requireMe, serverApi } from "@/lib/server";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Inbox" };

interface Row {
  id: string; status: string; lastMessageAt: string; unread: boolean;
  business: { id: string; name: string; slug: string; logoUrl: string | null; verified: boolean };
  preview: { body: string; side: string } | null;
}

export default async function InboxPage() {
  const tr = await getTr();
  await requireMe("/inbox");
  const { data } = await serverApi<{ data: Row[] }>("/me/conversations");
  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Inbox"}</Tr></h1>
      <p className="mt-2 text-sm text-ink-400"><Tr>{"Conversations with businesses. Businesses can only reply to conversations you start — announcements come through updates you opted in to."}</Tr></p>
      {data.length === 0 ? (
        <EmptyState tone="dark" className="mt-8" icon={<MessageCircle className="size-6" aria-hidden />} title={tr("No conversations yet")} action={<ButtonLink href="/discover"><Tr>{"Find businesses"}</Tr></ButtonLink>}><Tr>{"Tap “Message” on a business profile to ask about products, orders or competitions."}</Tr></EmptyState>
      ) : (
        <ul className="mt-6 divide-y divide-white/5 overflow-hidden rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
          {data.map((c) => (
            <li key={c.id}>
              <Link href={`/inbox/${c.id}`} className={clsx("flex items-center gap-3 px-4 py-4 hover:bg-white/[0.04]", c.unread && "bg-volt-400/[0.04]")}>
                <Avatar name={c.business.name} src={c.business.logoUrl} size={44} square />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 font-semibold"><bdi>{c.business.name}</bdi>{c.business.verified && <BadgeCheck className="size-4 fill-volt-400 text-ink-950" aria-label={tr("Verified business")} />}</span>
                  <span className={clsx("block truncate text-sm", c.unread ? "text-white" : "text-ink-400")}>{c.preview ? `${c.preview.side === "user" ? "You: " : ""}${c.preview.body}` : "…"}</span>
                </span>
                <span className="flex flex-col items-end gap-1 text-xs text-ink-500">
                  <LocalTime iso={c.lastMessageAt} style="relative" />
                  {c.unread && <span className="size-2 rounded-full bg-volt-400" aria-label={tr("Unread")} />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
