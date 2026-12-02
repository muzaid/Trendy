"use client";

import clsx from "clsx";
import { BellPlus, BellRing, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuthGate } from "@/components/video/auth-gate";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

/** "Get updates" (explicit marketing opt-in, separate from following) and "Message" on a business profile. */
export function BusinessActions({ businessId, name, subscribed: initial, canMessage, conversationId }: { businessId: string; name: string; subscribed: boolean; canMessage: boolean; conversationId: string | null }) {
  const tr = useTr();
  const gate = useAuthGate();
  const toast = useToast();
  const router = useRouter();
  const [subscribed, setSubscribed] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [composer, setComposer] = useState(false);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  async function toggle() {
    if (!gate.require(`Log in to get updates from ${name}`)) return;
    setBusy(true);
    try {
      await api(`/businesses/${businessId}/subscription`, { method: "PUT", body: { subscribed: !subscribed } });
      setSubscribed(!subscribed);
      toast("success", !subscribed ? `You'll get updates from ${name} (at most 2 a week)` : `Updates from ${name} turned off`);
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't update"); } finally { setBusy(false); }
  }

  function message() {
    if (!gate.require(`Log in to message ${name}`)) return;
    if (conversationId) router.push(`/inbox/${conversationId}`);
    else setComposer(true);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const r = await api<{ conversationId: string; held: boolean }>(`/businesses/${businessId}/conversations`, { method: "POST", body: { body } });
      if (r.held) toast("success", tr("Sent — it will be delivered after a quick review."));
      router.push(`/inbox/${r.conversationId}`);
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't send"); setSending(false); }
  }

  return (
    <>
      <button onClick={toggle} disabled={busy} aria-pressed={subscribed}
        title={tr(subscribed ? "You get this business's announcements" : "Get announcements from this business (separate from following)")}
        className={clsx("inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 transition", subscribed ? "bg-white/10 text-white ring-white/20" : "text-ink-100 ring-white/15 hover:bg-white/5")}>
        {subscribed ? <BellRing className="size-4 text-volt-400" aria-hidden /> : <BellPlus className="size-4" aria-hidden />}
        <Tr>{subscribed ? "Getting updates" : "Get updates"}</Tr>
      </button>
      {canMessage && (
        <button onClick={message} className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-ink-100 ring-1 ring-white/15 hover:bg-white/5">
          <MessageCircle className="size-4" aria-hidden /><Tr>{"Message"}</Tr></button>
      )}
      <Dialog open={composer} onClose={() => setComposer(false)} title={tr(`Message ${name}`)}>
        <form onSubmit={send} className="space-y-4 p-5">
          <p className="text-sm text-ink-400"><Tr>{"Your message goes to"}</Tr>{" "}{name}<Tr>{"'s team inbox. They'll reply here on VYBE — you can block them at any time."}</Tr></p>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={2000} required aria-label={tr("Message")}
            className="w-full rounded-2xl bg-white/[0.04] p-3 text-sm ring-1 ring-white/10 focus:ring-2 focus:ring-volt-400 focus:outline-none" placeholder={tr("Ask about a product, an order or a competition…")} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setComposer(false)}><Tr>{"Cancel"}</Tr></Button>
            <Button type="submit" loading={sending} disabled={!body.trim()}><Tr>{"Send"}</Tr></Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
