import type { Metadata } from "next";
import { requireMe, serverApi } from "@/lib/server";
import { NotificationList, type Note } from "./list";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireMe("/notifications");
  const r = await serverApi<{ data: Note[]; nextBefore: string | null }>("/me/notifications?limit=30");
  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold">Notifications</h1>
      <p className="mt-2 text-sm text-ink-400">In-app updates about your prizes, entries and businesses. Email and push delivery with preferences arrive in Milestone 6.</p>
      <NotificationList initial={r.data} nextBefore={r.nextBefore} />
    </div>
  );
}
