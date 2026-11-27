import { Spinner } from "@/components/ui/spinner";

export default function Loading() {
  return (
    <div className="grid h-[calc(100dvh-4rem-4.5rem)] place-items-center md:h-[calc(100dvh-4rem)]" aria-busy="true">
      <div className="flex aspect-[9/16] h-full max-h-[80%] items-center justify-center rounded-3xl bg-white/[0.03] ring-1 ring-white/10">
        <Spinner className="size-8 text-ink-400" label="Loading feed" />
      </div>
    </div>
  );
}
