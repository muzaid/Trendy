"use client";

import clsx from "clsx";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Select } from "@/components/ui/field";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const PERIODS = [
  { key: "all", label: "All time" }, { key: "current", label: "This round" }, { key: "month", label: "30 days" }, { key: "week", label: "7 days" }, { key: "today", label: "Today" },
] as const;
const STATUSES = [{ key: "all", label: "Any status" }, { key: "verified", label: "Verified delivered" }, { key: "in_progress", label: "Delivery in progress" }] as const;

type Current = { country?: string; region?: string; category?: string; period?: string; status?: string; rank?: string; q?: string };

/** Worldwide / country / region / category / period filters. Everything is in the URL so views are shareable. */
export function WinnerFilters({ current, countries, categories }: {
  current: Current;
  countries: { code: string; name: string; regions: { id: string; name: string }[] }[];
  categories: { slug: string; name: string }[];
}) {
  const tr = useTr();
  const router = useRouter();
  const [q, setQ] = useState(current.q ?? "");
  const go = (patch: Partial<Current>) => {
    const next = { ...current, ...patch };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v && !(k === "period" && v === "all") && !(k === "status" && v === "all")) p.set(k, v);
    router.push(`/winners${p.size ? `?${p}` : ""}`, { scroll: false });
  };
  const regions = countries.find((c) => c.code === current.country)?.regions ?? [];
  const submit = (e: FormEvent) => { e.preventDefault(); go({ q: q.trim() || undefined }); };

  return (
    <div className="mt-8 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex flex-wrap rounded-full bg-white/[0.04] p-1 ring-1 ring-white/10" aria-label={tr("Period")}>
          {PERIODS.map((p) => (
            <button key={p.key} type="button" onClick={() => go({ period: p.key })} aria-pressed={(current.period ?? "all") === p.key}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", (current.period ?? "all") === p.key ? "bg-white text-ink-950" : "text-ink-300 hover:text-white")}>
              <Tr>{String(p.label ?? "")}</Tr>
            </button>
          ))}
        </nav>
        <form onSubmit={submit} className="relative ms-auto w-full sm:w-64" role="search">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search winners, brands…")} aria-label={tr("Search winners")}
            className="h-10 w-full rounded-full bg-white/[0.04] pe-4 ps-9 text-sm ring-1 ring-white/10 placeholder:text-ink-500 focus:ring-2 focus:ring-volt-400 focus:outline-none" />
        </form>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Select aria-label={tr("Country")} value={current.country ?? ""} onChange={(e) => go({ country: e.target.value || undefined, region: undefined })}>
          <option value="">{tr("Worldwide")}</option>
          {countries.map((c) => <option key={c.code} value={c.code}><bdi>{c.name}</bdi></option>)}
        </Select>
        <Select aria-label={tr("Region")} value={current.region ?? ""} disabled={!regions.length} onChange={(e) => go({ region: e.target.value || undefined })}>
          <option value="">{current.country ? "All regions" : "Region"}</option>
          {regions.map((r) => <option key={r.id} value={r.id}><bdi>{r.name}</bdi></option>)}
        </Select>
        <Select aria-label={tr("Category")} value={current.category ?? ""} onChange={(e) => go({ category: e.target.value || undefined })}>
          <option value="">{tr("All categories")}</option>
          {categories.map((c) => <option key={c.slug} value={c.slug}><bdi>{c.name}</bdi></option>)}
        </Select>
        <Select aria-label={tr("Placing")} value={current.rank ?? ""} onChange={(e) => go({ rank: e.target.value || undefined })}>
          <option value="">{tr("Any placing")}</option>
          {[1, 2, 3].map((r) => <option key={r} value={r}>{r === 1 ? "1st" : r === 2 ? "2nd" : "3rd"} place</option>)}
        </Select>
        <Select aria-label={tr("Delivery status")} value={current.status ?? "all"} onChange={(e) => go({ status: e.target.value })}>
          {STATUSES.map((s) => <option key={s.key} value={s.key}><Tr>{String(s.label ?? "")}</Tr></option>)}
        </Select>
      </div>
    </div>
  );
}
