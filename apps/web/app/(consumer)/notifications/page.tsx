import type { Metadata } from "next";
import Link from "next/link";
import { requireMe, serverApi } from "@/lib/server";
import { PushToggle } from "@/components/pwa/push-toggle";
import { NotificationList, type Note } from "./list";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireMe("/notifications");
  const r = await serverApi<{ data: Note[]; nextBefore: string | null }>("/me/notifications?limit=30");
  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Notifications"}</Tr></h1>
      <p className="mt-2 text-sm text-ink-400"><Tr>{"Updates about your prizes, entries, messages and the businesses you follow."}</Tr>{" "}<Link href="/me/settings/notifications" className="underline hover:text-white"><Tr>{"Choose what you get"}</Tr></Link>.</p>
      <PushToggle compact />
      <NotificationList initial={r.data} nextBefore={r.nextBefore} />
    </div>
  );
}
