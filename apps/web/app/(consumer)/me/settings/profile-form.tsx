"use client";

import { updateProfileSchema } from "@vybe/domain";
import clsx from "clsx";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { Category, Me } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

export function ProfileForm({ me, categories }: { me: Me; categories: Category[] }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({
    displayName: me.profile.displayName,
    bio: me.profile.bio ?? "",
    avatarUrl: me.profile.avatarUrl ?? "",
    privateAccount: me.profile.privateAccount,
    interests: me.profile.interests,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...v, avatarUrl: v.avatarUrl.trim() || null };
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await api("/me/profile", { method: "PATCH", body: parsed.data });
      toast("success", tr("Profile saved"));
      router.push("/me");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      toast("error", err instanceof ApiError ? err.message : "Could not save");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-8 space-y-6">
      <Field label={tr("Name")} error={errors.displayName}>
        {(p) => <Input {...p} value={v.displayName} onChange={(e) => setV({ ...v, displayName: e.target.value })} invalid={!!errors.displayName} />}
      </Field>
      <Field label={tr("Bio")} optional error={errors.bio} hint={`${v.bio.length}/280`}>
        {(p) => <Textarea {...p} maxLength={280} value={v.bio} onChange={(e) => setV({ ...v, bio: e.target.value })} invalid={!!errors.bio} />}
      </Field>
      <Field label={tr("Avatar image URL")} optional error={errors.avatarUrl} hint={tr("Direct image uploads arrive with the media service in Milestone 2.")}>
        {(p) => <Input {...p} type="url" value={v.avatarUrl} onChange={(e) => setV({ ...v, avatarUrl: e.target.value })} invalid={!!errors.avatarUrl} placeholder="https://…" />}
      </Field>
      <div>
        <p className="mb-3 text-sm font-medium text-ink-100"><Tr>{"Interests"}</Tr></p>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => {
            const on = v.interests.includes(c.slug);
            return (
              <button
                key={c.slug}
                type="button"
                aria-pressed={on}
                onClick={() => setV({ ...v, interests: on ? v.interests.filter((s) => s !== c.slug) : [...v.interests, c.slug].slice(0, 12) })}
                className={clsx("inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ring-1 transition", on ? "bg-volt-400 text-ink-950 ring-volt-400" : "text-ink-200 ring-white/10 hover:ring-white/25")}
              >
                {on && <Check className="size-3.5" aria-hidden />}<bdi>{c.name}</bdi>
              </button>
            );
          })}
        </div>
      </div>
      <Checkbox
        checked={v.privateAccount}
        onChange={(e) => setV({ ...v, privateAccount: e.target.checked })}
        label={tr("Private account — only approved followers see your videos and follower lists.")}
      />
      <div className="flex justify-end gap-3 pt-2">
        <ButtonLink href="/me" variant="secondary"><Tr>{"Cancel"}</Tr></ButtonLink>
        <Button type="submit" loading={saving}><Tr>{"Save changes"}</Tr></Button>
      </div>
    </form>
  );
}
