import { Spinner } from "@/components/ui/spinner";
import { getTr } from "@/lib/i18n/server";

export default async function Loading() {
  const tr = await getTr();
  return (
    <div className="grid h-[calc(100dvh-4rem-4.5rem)] place-items-center md:h-[calc(100dvh-4rem)]" aria-busy="true">
      <div className="flex aspect-[9/16] h-full max-h-[80%] items-center justify-center rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
        <Spinner className="size-8 text-ink-400" label={tr("Loading feed")} />
      </div>
    </div>
  );
}
