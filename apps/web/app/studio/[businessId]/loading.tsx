import { Skeleton } from "@/components/ui/feedback";
import { getTr } from "@/lib/i18n/server";

export default async function Loading() {
  const tr = await getTr();
  return (
    <div role="status" aria-busy="true" aria-label={tr("Loading")}>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-3 h-9 w-80" />
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Skeleton className="h-64 rounded-3xl lg:col-span-2" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    </div>
  );
}
