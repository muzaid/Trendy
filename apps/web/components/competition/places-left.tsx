import clsx from "clsx";
import { Flame, Lock, Users } from "lucide-react";
import { Tr } from "@/components/i18n/tr";
import type { Places } from "@/lib/competition-types";

/**
 * Shown when a competition limits how many people can take part: "Hurry up — only N places left", or that every place
 * has been taken. Counts come from the server (people with an entry pending, in review or accepted).
 */
export function PlacesLeft({ places, status, variant = "card", className }: { places: Places | null | undefined; status: string; variant?: "card" | "panel"; className?: string }) {
  if (!places || !["active", "scheduled"].includes(status)) return null;
  const pct = Math.min(100, Math.round((places.taken / places.limit) * 100));
  const one = places.left === 1;

  const line = places.full ? (
    <><Lock className="size-4 shrink-0" aria-hidden /><span><Tr>{"All"}</Tr>{" "}{places.limit.toLocaleString("en")}{" "}<Tr>{"places have been taken"}</Tr></span></>
  ) : status === "scheduled" ? (
    <><Users className="size-4 shrink-0" aria-hidden /><span><Tr>{"Limited to"}</Tr>{" "}{places.limit.toLocaleString("en")}{" "}<Tr>{"participants"}</Tr></span></>
  ) : (
    <><Flame className="size-4 shrink-0" aria-hidden /><span><strong><Tr>{"Hurry up!"}</Tr></strong>{" "}<Tr>{"Only"}</Tr>{" "}<strong>{places.left.toLocaleString("en")}</strong>{" "}<Tr>{one ? "place left" : "places left"}</Tr></span></>
  );

  const tone = places.full ? "text-ink-200" : status === "scheduled" ? "text-ink-100" : "text-warning-500";
  const bar = places.full ? "bg-ink-400" : "bg-warning-500";

  if (variant === "card") {
    return (
      <div className={clsx("space-y-1.5", className)}>
        <p className={clsx("flex items-center gap-1.5 text-xs font-semibold", tone)}>{line}</p>
        {status === "active" && (
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`${places.taken} / ${places.limit}`}>
            <div className={clsx("h-full rounded-full", bar)} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={clsx("rounded-2xl p-4 ring-1", places.full ? "bg-white/[0.04] ring-white/10" : "bg-warning-500/10 ring-warning-500/30", className)}>
      <p className={clsx("flex items-center gap-2 text-base font-semibold", tone)}>{line}</p>
      {status === "active" && (
        <>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`${places.taken} / ${places.limit}`}>
            <div className={clsx("h-full rounded-full", bar)} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-xs text-ink-300">
            {places.taken.toLocaleString("en")} / {places.limit.toLocaleString("en")}{" "}<Tr>{"places taken."}</Tr>{" "}
            <Tr>{places.full ? "A place opens again if someone's entries are all withdrawn or rejected." : "Places go to the first people to enter."}</Tr>
          </p>
        </>
      )}
    </div>
  );
}
