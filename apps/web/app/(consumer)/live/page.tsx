import { Radio } from "lucide-react";
import type { Metadata } from "next";
import { LiveCard, type LiveCardData } from "@/components/live/live-card";
import { EmptyState } from "@/components/ui/feedback";
import { serverApi } from "@/lib/server";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata: Metadata = { title: "Live" };

export default async function LivePage() {
  const tr = await getTr();
  const r = await serverApi<{ live: LiveCardData[]; upcoming: LiveCardData[]; replays?: LiveCardData[]; available: boolean }>("/live");
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <p className="flex items-center gap-2 text-sm font-semibold text-danger-500"><Radio className="size-4" aria-hidden /><Tr>{"Live"}</Tr></p>
      <h1 className="mt-2 font-display text-3xl font-bold"><Tr>{"Live from businesses"}</Tr></h1>
      <p className="mt-2 max-w-2xl text-ink-300"><Tr>{"Cook-alongs, launches, Q&As and live competitions. Chat is moderated; hosts can slow it down, filter words and remove messages."}</Tr></p>
      {!r.available ? (
        <EmptyState tone="dark" className="mt-8" icon={<Radio className="size-6" aria-hidden />} title={tr("Live isn't available where you are yet")} />
      ) : (
        <>
          <h2 className="mt-8 font-display text-xl font-semibold"><Tr>{"Live now"}</Tr></h2>
          {r.live.length ? <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{r.live.map((e) => <LiveCard key={e.id} e={e} />)}</div> : <p className="mt-2 text-sm text-ink-400"><Tr>{"Nobody's live right now."}</Tr></p>}
          <h2 className="mt-10 font-display text-xl font-semibold"><Tr>{"Coming up"}</Tr></h2>
          {r.upcoming.length ? <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{r.upcoming.map((e) => <LiveCard key={e.id} e={e} />)}</div> : <p className="mt-2 text-sm text-ink-400"><Tr>{"No events scheduled yet."}</Tr></p>}
          {(r.replays?.length ?? 0) > 0 && (
            <>
              <h2 className="mt-10 font-display text-xl font-semibold"><Tr>{"Replays"}</Tr></h2>
              <p className="mt-1 text-sm text-ink-400"><Tr>{"Recent lives, kept for 30 days when the business allows it."}</Tr></p>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{r.replays!.map((e) => <LiveCard key={e.id} e={e} replay />)}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
