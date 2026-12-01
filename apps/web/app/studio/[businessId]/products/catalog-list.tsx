"use client";

import { formatMoney } from "@vybe/domain";
import clsx from "clsx";
import { ExternalLink, Package, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import type { ProductDto } from "@/lib/types";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Live" },
  { key: "draft", label: "Drafts" },
  { key: "review", label: "In review" },
] as const;

export function priceText(p: Pick<ProductDto, "price" | "currency">) {
  if (!p.price) return "—";
  return p.price.min === p.price.max ? formatMoney(p.price.min, p.currency) : `${formatMoney(p.price.min, p.currency)} – ${formatMoney(p.price.max, p.currency)}`;
}

export function statusBadge(p: ProductDto) {
  if (p.policyStatus === "rejected") return <Badge tone="danger">Rejected</Badge>;
  if (p.policyStatus === "pending_review") return <Badge tone="warning">In review</Badge>;
  if (p.status === "active") return <Badge tone="success">Live</Badge>;
  if (p.status === "draft") return <Badge>Draft</Badge>;
  return <Badge>Archived</Badge>;
}

export function CatalogList({ businessId, items, canManage }: { businessId: string; items: ProductDto[]; canManage: boolean }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [q, setQ] = useState("");
  const list = useMemo(() => items.filter((p) => {
    if (filter === "active" && !(p.status === "active" && p.policyStatus === "approved")) return false;
    if (filter === "draft" && p.status !== "draft") return false;
    if (filter === "review" && p.policyStatus === "approved") return false;
    const s = q.trim().toLowerCase();
    return !s || p.title.toLowerCase().includes(s) || p.variants.some((v) => v.sku?.toLowerCase().includes(s));
  }), [items, filter, q]);

  if (items.length === 0) {
    return (
      <EmptyState icon={<Package className="size-6" aria-hidden />} title="Add your first product"
        action={canManage ? <ButtonLink href={`/studio/${businessId}/products/new`} icon={<Plus className="size-4" aria-hidden />}>Add product</ButtonLink> : undefined}>
        Products can be tagged in your videos, so viewers can tap straight through to buy.
      </EmptyState>
    );
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter products">
          {FILTERS.map((f) => (
            <button key={f.key} role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}
              className={clsx("rounded-full px-3.5 py-1.5 text-sm font-semibold", filter === f.key ? "bg-ink-900 text-white" : "text-ink-500 hover:bg-ink-50")}>
              {f.label}
            </button>
          ))}
        </div>
        <label className="relative">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title or SKU" className="h-9 w-56 rounded-full bg-ink-50 pe-3 ps-9 text-sm ring-1 ring-ink-200 outline-none focus:ring-2 focus:ring-ink-900" />
        </label>
      </div>
      {list.length === 0 ? <p className="py-10 text-center text-sm text-ink-500">No products match.</p> : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-start text-sm">
            <thead className="text-xs tracking-wide text-ink-500 uppercase">
              <tr><th scope="col" className="pb-3 font-semibold">Product</th><th scope="col" className="pb-3 font-semibold">Status</th><th scope="col" className="pb-3 text-end font-semibold">Price</th><th scope="col" className="pb-3 text-end font-semibold">Stock</th><th scope="col" className="pb-3 text-end font-semibold">In videos</th><th className="pb-3"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {list.map((p) => {
                const stock = p.variants.some((v) => v.inventory === null || v.inventory === undefined) ? null : p.variants.reduce((s, v) => s + (v.inventory ?? 0), 0);
                return (
                  <tr key={p.id}>
                    <td className="py-3 pe-4">
                      <div className="flex items-center gap-3">
                        <span className="size-12 shrink-0 overflow-hidden rounded-xl bg-ink-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {p.images[0] ? <img src={p.images[0].url} alt="" className="size-full object-cover" /> : <Package className="m-3.5 size-5 text-ink-400" aria-hidden />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink-900">{p.title}{p.kind === "service" && <span className="ms-2 rounded bg-info-500/15 px-1.5 py-0.5 align-middle text-[10px] font-bold text-info-500 uppercase">Service</span>}</p>
                          <p className="text-xs text-ink-500">{p.variants.length} option{p.variants.length === 1 ? "" : "s"}{p.price?.onSale ? ` · up to ${p.price.maxDiscountPct}% off` : ""}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pe-4">{statusBadge(p)}</td>
                    <td className="py-3 pe-4 text-end whitespace-nowrap text-ink-800 tabular-nums">{priceText(p)}</td>
                    <td className={clsx("py-3 pe-4 text-end tabular-nums", stock === 0 ? "font-semibold text-danger-500" : "text-ink-700")}>{stock === null ? "Not tracked" : stock === 0 ? "Sold out" : stock}</td>
                    <td className="py-3 pe-4 text-end text-ink-700 tabular-nums">{p.taggedVideos ?? 0}</td>
                    <td className="py-3 text-end whitespace-nowrap">
                      {p.status === "active" && p.policyStatus === "approved" && (
                        <Link href={`/p/${p.id}`} className="me-1 inline-flex rounded-full p-2 text-ink-500 hover:bg-ink-50 hover:text-ink-900" aria-label={`View ${p.title} as a customer`}><ExternalLink className="size-4" /></Link>
                      )}
                      <Link href={`/studio/${businessId}/products/${p.id}`} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50">
                        <Pencil className="size-3.5" aria-hidden />{canManage ? "Edit" : "View"}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
