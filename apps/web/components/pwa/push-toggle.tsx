"use client";

import { BellRing, BellOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { currentSubscription, disablePush, enablePush, pushSupport } from "@/lib/push";
import { useTr } from "@/components/i18n/provider";
import { Tr } from "@/components/i18n/tr";

type State = "loading" | "on" | "off" | "denied" | "insecure" | "unsupported" | "ios-needs-install" | "unavailable";

const HELP: Partial<Record<State, string>> = {
  insecure: "Phone notifications need a secure (https) address. They'll work once VYBE is served over https.",
  unsupported: "This browser can't show notifications. Try Chrome, Edge, Firefox or Safari.",
  "ios-needs-install": "On iPhone, add VYBE to your Home Screen first (Share → Add to Home Screen), then turn notifications on from the app.",
  unavailable: "Phone notifications aren't set up on this server yet.",
  denied: "Notifications are blocked for VYBE in your browser settings. Allow them there, then try again.",
};

/** Turn push notifications on or off for this device. Compact mode is the prompt shown above the notifications list. */
export function PushToggle({ compact = false }: { compact?: boolean }) {
  const tr = useTr();
  const toast = useToast();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = pushSupport();
    if (s !== "ok") { setState(s); return; }
    if (Notification.permission === "denied") { setState("denied"); return; }
    void currentSubscription().then((sub) => setState(sub ? "on" : "off")).catch(() => setState("off"));
  }, []);

  if (state === "loading" || (compact && state !== "off")) return null;

  async function toggle() {
    setBusy(true);
    try {
      if (state === "on") { await disablePush(); setState("off"); toast("success", tr("Notifications turned off on this device")); return; }
      const r = await enablePush();
      setState(r);
      if (r === "on") toast("success", tr("Notifications are on. We'll tell you about votes, prizes and replies."));
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Couldn't change notifications");
    } finally { setBusy(false); }
  }

  const can = state === "on" || state === "off";
  return (
    <div className={compact ? "mt-5 flex items-center gap-3 rounded-2xl bg-volt-400/10 p-4 ring-1 ring-volt-400/30" : "flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10"}>
      {state === "on" ? <BellRing className="size-5 shrink-0 text-volt-400" aria-hidden /> : <BellOff className="size-5 shrink-0 text-ink-300" aria-hidden />}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold"><Tr>{state === "on" ? "Phone notifications are on for this device" : "Get notified on this device"}</Tr></p>
        <p className="text-ink-300"><Tr>{can ? "Votes on your entries, prize updates, replies and challenges ending soon. Same choices as below." : HELP[state]}</Tr></p>
      </div>
      {can && <Button size="sm" variant={state === "on" ? "secondary" : "primary"} loading={busy} onClick={() => void toggle()}><Tr>{state === "on" ? "Turn off" : "Turn on"}</Tr></Button>}
    </div>
  );
}
