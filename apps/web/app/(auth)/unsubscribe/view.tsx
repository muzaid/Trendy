"use client";

import { MailX } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";

/** One-click unsubscribe from a business's update emails. Needs a confirming click (link scanners shouldn't unsubscribe people). */
function Unsubscribe() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(token ? null : "This link is missing its token.");
  const [loading, setLoading] = useState(false);
  async function go() {
    setLoading(true);
    try { setDone((await api<{ business: string }>("/unsubscribe", { method: "POST", body: { token } })).business); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Something went wrong"); }
    finally { setLoading(false); }
  }
  if (done) {
    return (
      <div className="mt-10 space-y-3" role="status">
        <p className="flex items-center gap-2 text-ink-100"><MailX className="size-5 text-volt-400" aria-hidden /><Tr>{"You won't get updates from"}</Tr>{" "}{done}{" "}<Tr>{"any more."}</Tr></p>
        <p className="text-sm text-ink-400"><Tr>{"Changed your mind? Tap “Get updates” on their profile. Manage everything in"}</Tr>{" "}<Link href="/me/settings/notifications" className="underline"><Tr>{"notification settings"}</Tr></Link>.</p>
      </div>
    );
  }
  return (
    <div className="mt-10 space-y-5">
      {error && <Alert kind="danger">{error}</Alert>}
      <Button size="lg" className="w-full" loading={loading} disabled={!token} onClick={go}><Tr>{"Unsubscribe"}</Tr></Button>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <div className="animate-rise">
      <h1 className="font-display text-4xl font-bold"><Tr>{"Stop these emails?"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"You'll stop getting announcements from this business. Security, prize and message emails aren't affected."}</Tr></p>
      <Suspense><Unsubscribe /></Suspense>
    </div>
  );
}
