"use client";

import clsx from "clsx";
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { compact } from "@/lib/format";
import { useAuthGate } from "./auth-gate";
import { Tr } from "@/components/i18n/tr";

export function FollowButton({ businessId, name, initialFollowing, initialFollowers }: { businessId: string; name: string; initialFollowing: boolean; initialFollowers: number }) {
  const gate = useAuthGate();
  const toast = useToast();
  const [following, setFollowing] = useState(initialFollowing);
  const [followers, setFollowers] = useState(initialFollowers);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (!gate.require(`Log in to follow ${name}`)) return;
    const next = !following;
    setFollowing(next);
    setFollowers((n) => n + (next ? 1 : -1));
    setBusy(true);
    try {
      const res = await api<{ following: boolean; followers: number }>(`/businesses/${businessId}/follow`, { method: next ? "PUT" : "DELETE" });
      setFollowing(res.following);
      setFollowers(res.followers);
    } catch (e) {
      setFollowing(!next);
      setFollowers((n) => n + (next ? -1 : 1));
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <p className="text-sm text-ink-300"><span className="font-display text-lg font-bold text-white">{compact(followers)}</span>{" "}<Tr>{"follower"}</Tr>{followers === 1 ? "" : "s"}</p>
      <button
        onClick={toggle}
        disabled={busy}
        aria-pressed={following}
        className={clsx("h-10 rounded-full px-6 text-sm font-semibold transition disabled:opacity-70", following ? "bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/15" : "bg-volt-400 text-ink-950 hover:bg-volt-300")}
      >
        <Tr>{following ? "Following" : "Follow"}</Tr>
      </button>
    </div>
  );
}
