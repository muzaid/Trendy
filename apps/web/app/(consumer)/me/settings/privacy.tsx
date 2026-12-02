"use client";

import { Download, ShieldAlert, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

interface Deletion { canDelete: boolean; blockers: { code: string; message: string; link?: string }[]; kept: string[] }

/** Settings → Your data: download everything linked to the account, or delete the account. */
export function YourData() {
  const tr = useTr();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const [check, setCheck] = useState<Deletion | null>(null);
  const [checking, setChecking] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const data = await api<unknown>("/me/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `vybe-data-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      URL.revokeObjectURL(url);
      toast("success", tr("Your data file has been downloaded"));
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't prepare your data");
    } finally { setExporting(false); }
  }

  async function start() {
    setChecking(true);
    try { setCheck(await api<Deletion>("/me/deletion")); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't check your account"); }
    finally { setChecking(false); }
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    setDeleting(true);
    setErrors({});
    try {
      await api("/me/delete", { method: "POST", body: { password, confirm } });
      window.location.assign("/?account=deleted");
    } catch (err) {
      if (err instanceof ApiError) { const fe = err.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast("error", err.message); }
      setDeleting(false);
    }
  }

  return (
    <section id="your-data" aria-labelledby="data-h" className="mt-6 scroll-mt-24 rounded-3xl bg-white/[0.03] p-5 ring-1 ring-white/10">
      <h2 id="data-h" className="flex items-center gap-2 font-display text-lg font-semibold"><ShieldAlert className="size-5 text-volt-400" aria-hidden /><Tr>{"Your data"}</Tr></h2>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
        <p className="max-w-md text-sm text-ink-300"><Tr>{"Download a file (JSON) with everything VYBE holds that is linked to your account. Passwords and security codes aren't included."}</Tr></p>
        <Button variant="secondary" size="sm" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={download}><Tr>{"Download my data"}</Tr></Button>
      </div>

      <div className="mt-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
        <h3 className="font-semibold"><Tr>{"Delete account"}</Tr></h3>
        <p className="mt-1 text-sm text-ink-300"><Tr>{"This can't be undone. Your profile, likes, follows, comments, reviews, posts and personal videos are removed, and you're signed out everywhere."}</Tr></p>
        {!check && <Button className="mt-3" variant="ghost" size="sm" loading={checking} onClick={start}><Tr>{"Delete my account…"}</Tr></Button>}
        {check && !check.canDelete && (
          <Alert kind="warning" title={tr("You can't delete your account yet")} className="mt-3">
            <ul className="list-disc space-y-1 ps-5">
              {check.blockers.map((b) => <li key={b.code + b.message}>{b.message} {b.link && <Link href={b.link} className="underline"><Tr>{"Go there"}</Tr></Link>}</li>)}
            </ul>
          </Alert>
        )}
        {check?.canDelete && (
          <form onSubmit={remove} noValidate className="mt-3 space-y-4">
            {check.kept.length > 0 && (
              <div className="text-sm text-ink-300">
                <p><Tr>{"Some records are kept because other people rely on them. They will no longer show your name:"}</Tr></p>
                <ul className="mt-1 list-disc space-y-0.5 ps-5">{check.kept.map((k) => <li key={k}><Tr>{k}</Tr></li>)}</ul>
              </div>
            )}
            <Field label={tr("Password")} error={errors.password}>{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />}</Field>
            <Field label={tr("Type DELETE to confirm")} error={errors.confirm}>{(p) => <Input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={!!errors.confirm} autoComplete="off" />}</Field>
            <Button type="submit" variant="danger" icon={<Trash2 className="size-4" aria-hidden />} loading={deleting} disabled={!password || confirm !== "DELETE"}><Tr>{"Delete my account permanently"}</Tr></Button>
          </form>
        )}
      </div>
    </section>
  );
}
