import { Sparkles } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { compact } from "@/lib/format";
import { getFlags } from "@/lib/i18n/server";
import { getMe, serverApi } from "@/lib/server";
import type { Category } from "@/lib/types";
import type { CreatorStats } from "@/lib/x3-types";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Creators" };

interface Row { handle: string; displayName: string; avatarUrl: string | null; headline: string; categories: string[]; city: string | null; availability: string; stats: CreatorStats | null }

export default async function CreatorsPage({ searchParams }: { searchParams: Promise<{ category?: string; q?: string }> }) {
  const tr = await getTr();
  const sp = await searchParams;
  if (!(await getFlags()).creators) notFound();
  const qs = new URLSearchParams({ ...(sp.category && { category: sp.category }), ...(sp.q && { q: sp.q }) }).toString();
  const [r, cats, me] = await Promise.all([serverApi<{ data: Row[] }>(`/creators${qs ? `?${qs}` : ""}`), serverApi<{ data: Category[] }>("/categories"), getMe().catch(() => null)]);
  const catName = new Map(cats.data.map((c) => [c.slug, c.name]));
  return (
    <div className="mx-auto max-w-6xl px-5 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-3xl font-bold"><Sparkles className="size-7 text-volt-400" aria-hidden /><Tr>{"Creators"}</Tr></h1>
          <p className="mt-2 text-ink-300"><Tr>{"People who make videos with businesses on VYBE. Audience numbers appear only when a creator chooses to share them."}</Tr></p>
        </div>
        {me && <Link href="/me/creator" className="rounded-full bg-volt-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-volt-300"><Tr>{"Your creator hub"}</Tr></Link>}
      </div>
      <form className="mt-6 flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q} aria-label={tr("Search creators")} placeholder={tr("Search creators")} className="h-10 rounded-full bg-white/5 px-4 text-sm ring-1 ring-white/15" />
        <select name="category" defaultValue={sp.category ?? ""} aria-label={tr("Category")} className="h-10 rounded-full bg-white/5 px-3 text-sm ring-1 ring-white/15">
          <option value="" className="bg-ink-900">{tr("All categories")}</option>
          {cats.data.map((c) => <option key={c.slug} value={c.slug} className="bg-ink-900"><Tr>{c.name}</Tr></option>)}
        </select>
        <button type="submit" className="h-10 rounded-full bg-white/10 px-4 text-sm font-semibold hover:bg-white/15"><Tr>{"Search"}</Tr></button>
      </form>
      {r.data.length === 0 ? <EmptyState tone="dark" className="mt-8" title={tr("No creators found")}><Tr>{"Try another category."}</Tr></EmptyState> : (
        <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {r.data.map((c) => (
            <li key={c.handle}>
              <Link href={`/creators/${c.handle}`} className="block h-full rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10 hover:bg-white/[0.06]">
                <span className="flex items-center gap-3">
                  <Avatar name={c.displayName} src={c.avatarUrl} size={44} />
                  <span className="min-w-0"><span className="block truncate font-semibold text-white"><bdi>{c.displayName}</bdi></span><span className="text-sm text-ink-300">@{c.handle}{c.city && ` · ${c.city}`}</span></span>
                </span>
                <span className="mt-3 block text-sm text-ink-200"><bdi>{c.headline}</bdi></span>
                <span className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  {c.categories.map((k) => <span key={k} className="rounded-full bg-white/10 px-2 py-0.5 text-ink-200"><Tr>{catName.get(k) ?? k}</Tr></span>)}
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-ink-200"><Tr>{c.availability === "open" ? "Open to work" : c.availability === "limited" ? "Limited availability" : "Not taking work"}</Tr></span>
                </span>
                {c.stats && <span className="mt-3 block text-xs text-ink-400">{compact(c.stats.views90d)}{" "}<Tr>{"views ·"}</Tr>{" "}{compact(c.stats.likes90d)}{" "}<Tr>{"likes in 90 days"}</Tr></span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
