"use client";

import { ExternalLink, Plus, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export interface StudioCommunity { id: string; slug: string; name: string; description: string; status: "active" | "archived"; members: number }

const RULES_TEMPLATE = "1. Be kind and respectful.\n2. Stay on topic.\n3. No selling, spam or affiliate links.\n4. Don't share other people's personal information.";

export function CommunitiesManager({ businessId, items }: { businessId: string; items: StudioCommunity[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(items.length === 0);
  const [f, setF] = useState({ name: "", description: "", rules: RULES_TEMPLATE });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function create() {
    setBusy("create");
    setErrors({});
    try {
      await api(`/businesses/${businessId}/communities`, { method: "POST", body: f });
      toast("success", tr("Community created"));
      setCreating(false);
      setF({ name: "", description: "", rules: RULES_TEMPLATE });
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(Object.fromEntries((e.details ?? []).map((d) => [d.path, d.message])));
        toast("error", e.message);
      } else toast("error", tr("Couldn't create the community"));
    } finally { setBusy(null); }
  }
  async function setStatus(c: StudioCommunity, status: "active" | "archived") {
    setBusy(c.id);
    try {
      await api(`/communities/${c.id}`, { method: "PATCH", body: { status } });
      toast("success", status === "archived" ? "Archived — it's now read-only" : "Reopened");
      router.refresh();
    } catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't save"); } finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <Panel title={tr("Your communities")} action={!creating && <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}><Tr>{"New community"}</Tr></Button>}>
        {items.length === 0 ? <EmptyState icon={<UsersRound className="size-6" aria-hidden />} title={tr("No communities yet")}><Tr>{"Create one below."}</Tr></EmptyState> : (
          <ul className="divide-y divide-ink-100">
            {items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink-900">{c.name}</p>
                  <p className="line-clamp-1 text-sm text-ink-500">{c.description}</p>
                </div>
                <span className="text-sm text-ink-600">{c.members}{" "}<Tr>{"member"}</Tr>{c.members === 1 ? "" : "s"}</span>
                <Badge tone={c.status === "active" ? "success" : "neutral"}><Tr>{c.status === "active" ? "Active" : "Archived"}</Tr></Badge>
                <ButtonLink href={`/communities/${c.slug}`} size="sm" variant="outline-light" icon={<ExternalLink className="size-4" aria-hidden />}><Tr>{"Open & moderate"}</Tr></ButtonLink>
                <Button size="sm" variant="ghost" className="text-ink-600" loading={busy === c.id} onClick={() => void setStatus(c, c.status === "active" ? "archived" : "active")}><Tr>{c.status === "active" ? "Archive" : "Reopen"}</Tr></Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {creating && (
        <Panel title={tr("New community")}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <Field tone="light" label={tr("Name")} error={errors.name}>{(p) => <Input tone="light" {...p} value={f.name} maxLength={60} placeholder={tr("Saffron Home Cooks")} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
            <Field tone="light" label={tr("What it's for")} error={errors.description}>{(p) => <Textarea tone="light" {...p} value={f.description} maxLength={500} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
            <Field tone="light" label={tr("Rules")} hint={tr("Members accept these when they join. VYBE's community guidelines always apply too.")} error={errors.rules}>{(p) => <Textarea tone="light" {...p} value={f.rules} maxLength={3000} className="min-h-36" onChange={(e) => setF({ ...f, rules: e.target.value })} />}</Field>
            <p className="text-xs text-ink-500"><Tr>{"Built-in anti-spam: new members can post links after 24 hours, posts are rate-limited, and anyone can report a post to VYBE."}</Tr></p>
            <div className="flex gap-2">
              <Button type="submit" loading={busy === "create"}><Tr>{"Create community"}</Tr></Button>
              {items.length > 0 && <Button type="button" variant="ghost" className="text-ink-600" onClick={() => setCreating(false)}><Tr>{"Cancel"}</Tr></Button>}
            </div>
          </form>
        </Panel>
      )}
    </div>
  );
}
