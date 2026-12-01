import type { Metadata } from "next";
import Link from "next/link";
import { requireMe, serverApi } from "@/lib/server";
import { PushToggle } from "@/components/pwa/push-toggle";
import { NotificationSettings, type PrefsResponse } from "./settings";
import { Tr } from "@/components/i18n/tr";

export const metadata: Metadata = { title: "Notification settings" };

export default async function NotificationSettingsPage() {
  const me = await requireMe("/me/settings/notifications");
  const [prefs, log] = await Promise.all([
    serverApi<PrefsResponse>("/me/notification-preferences"),
    serverApi<{ data: { id: string; title: string; status: string; reason: string | null; scheduledFor: string | null; sentAt: string | null; createdAt: string }[] }>("/me/notification-deliveries"),
  ]);
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <nav className="text-sm text-ink-400"><Link href="/me/settings" className="hover:text-white"><Tr>{"Settings"}</Tr></Link>{" "}<Tr>{"/ Notifications"}</Tr></nav>
      <h1 className="mt-2 font-display text-3xl font-bold"><Tr>{"Notifications"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Choose what reaches you and how. Security notices and in-app prize updates are always on, because you need them to keep your account and rewards safe."}</Tr></p>
      <div className="mt-6"><PushToggle /></div>
      <NotificationSettings initial={prefs} emailVerified={me.emailVerified} log={log.data} />
    </div>
  );
}
