"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface OrderList {
  key: string;
  title: string;
  help: string;
  order: string[];
  labels: Record<string, string>;
  override: { reason: string; updatedAt: string } | null;
}

export function OrderEditor({ list: data, canEdit }: { list: OrderList; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [order, setOrder] = useState(data.order);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const changed = order.join() !== data.order.join();

  const move = (i: number, by: -1 | 1) => setOrder((o) => {
    const next = [...o];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    return next;
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/layout/${data.key}`, { method: "PUT", body: { order, reason } });
      toast("success", `${data.title}: order saved`);
      setReason("");
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title={data.title}>
      <p className="text-sm text-ink-600">{data.help}</p>
      <p className="mt-1 text-xs text-ink-500">
        {data.override ? `Last changed ${new Date(data.override.updatedAt).toLocaleString()} · reason: “${data.override.reason}”` : "Using the code default order."}
      </p>
      <form onSubmit={save}>
        <ol className="mt-4 divide-y divide-ink-100 rounded-2xl ring-1 ring-ink-100">
          {order.map((k, i) => (
            <li key={k} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-5 text-sm font-semibold text-ink-500">{i + 1}</span>
              <span className="flex-1 font-medium text-ink-950">{data.labels[k] ?? k}{i === 0 && data.key === "businessProfileTabs" && <span className="ms-2 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-600">Opens first</span>}</span>
              {canEdit && (
                <span className="flex gap-1">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${data.labels[k] ?? k} up`}
                    className="rounded-full p-1.5 text-ink-600 hover:bg-ink-100 disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Move ${data.labels[k] ?? k} down`}
                    className="rounded-full p-1.5 text-ink-600 hover:bg-ink-100 disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
                </span>
              )}
            </li>
          ))}
        </ol>
        {canEdit && (
          <div className="mt-4 space-y-3">
            <Field tone="light" label="Reason">{(p) => <Input {...p} tone="light" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why are you changing the order?" />}</Field>
            <div className="flex gap-2">
              <Button type="submit" loading={busy} disabled={!changed || reason.trim().length < 5}>Save order</Button>
              {changed && <Button type="button" variant="ghost" onClick={() => setOrder(data.order)}>Undo changes</Button>}
            </div>
          </div>
        )}
      </form>
    </Panel>
  );
}
