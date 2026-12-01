"use client";

import { getCountry } from "@vybe/domain";
import { BadgeCheck, CheckCircle2, ExternalLink, FileImage, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export interface VerificationRequest {
  id: string; level: string; label: string; status: string; method: string;
  details: Record<string, string>; documents: { id: string; url: string }[]; note: string | null;
  createdAt: string; reviewedAt: string | null; expiresAt: string | null;
  business: { id: string; name: string; slug: string; country: string; websiteUrl: string | null; contactEmail: string | null; status: string; createdAt: string; owner: string; ownerEmail: string };
  activeLevels: string[];
}

const DETAIL_LABEL: Record<string, string> = {
  fullName: "Full name", documentType: "Document", legalName: "Legal name", registrationNumber: "Registration no.", registrationCountry: "Country",
  contactPhone: "Phone", purpose: "Purpose", source: "Source", email: "Email",
};

export function VerificationQueue({ items, mode }: { items: VerificationRequest[]; mode: "pending" | "verified" | "rejected" }) {
  if (!items.length) return <EmptyState className="mt-8" icon={<CheckCircle2 className="size-6" aria-hidden />} title={mode === "pending" ? "No requests waiting" : "Nothing here"} />;
  return <div className="mt-6 space-y-4">{items.map((v) => <Row key={v.id} v={v} mode={mode} />)}</div>;
}

function Row({ v, mode }: { v: VerificationRequest; mode: "pending" | "verified" | "rejected" }) {
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const b = v.business;

  async function call(key: string, path: string, body: object, ok: string) {
    setBusy(key);
    try { await api(path, { method: "POST", body }); toast("success", ok); router.refresh(); }
    catch (e) { toast("error", e instanceof ApiError ? e.message : "Couldn't record"); }
    finally { setBusy(null); }
  }

  return (
    <Panel>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="text-sm">
          <p className="text-xs font-bold tracking-wide text-ink-600 uppercase">{v.label}</p>
          <p className="font-display text-lg font-semibold text-ink-950">{b.name}</p>
          <p className="text-ink-600">
            {getCountry(b.country)?.name ?? b.country} · owner {b.owner} ({b.ownerEmail}) · joined <LocalTime iso={b.createdAt} style="date" />
            {b.status !== "active" && <strong className="text-danger-500"> · business {b.status}</strong>}
          </p>
          <p className="mt-1 text-xs text-ink-600">Current checks: {v.activeLevels.length ? v.activeLevels.join(", ") : "none"} · requested <LocalTime iso={v.createdAt} /></p>
          <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
            {Object.entries(v.details).map(([k, val]) => (
              <div key={k}><dt className="text-xs text-ink-600">{DETAIL_LABEL[k] ?? k}</dt><dd className="text-ink-900">{k === "registrationCountry" ? getCountry(val)?.name ?? val : val}</dd></div>
            ))}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            {v.documents.length === 0 ? <span className="text-xs text-ink-600">No documents attached.</span> : v.documents.map((d, i) => (
              <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-semibold text-ink-800 ring-1 ring-ink-100 hover:bg-ink-100">
                <FileImage className="size-3.5" aria-hidden />Document {i + 1}
              </a>
            ))}
          </div>
          <ul className="mt-3 space-y-1 text-ink-700">
            <li><Link href={`/b/${b.slug}`} target="_blank" className="inline-flex items-center gap-1 underline">Public profile <ExternalLink className="size-3" aria-hidden /></Link></li>
            {b.websiteUrl && <li>Website: <a href={b.websiteUrl} target="_blank" rel="noreferrer noopener" className="underline">{b.websiteUrl}</a></li>}
            {b.contactEmail && <li>Contact: {b.contactEmail}</li>}
          </ul>
          {v.note && mode !== "pending" && <p className="mt-3 rounded-xl bg-ink-50 p-3 text-ink-700"><strong>Decision note:</strong> {v.note}</p>}
          {v.expiresAt && mode === "verified" && <p className="mt-2 text-xs text-ink-600">Expires <LocalTime iso={v.expiresAt} style="date" /></p>}
        </div>
        {mode !== "rejected" && (
          <div className="space-y-2 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
            <Textarea tone="light" rows={3} aria-label="Note to the business" value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={mode === "pending" ? "What you checked, or what's missing (sent to the business)" : "Why the check is being removed (sent to the business)"} />
            {mode === "pending" ? (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline-light" icon={<XCircle className="size-4" aria-hidden />} loading={busy === "rejected"} disabled={note.trim().length < 5}
                  onClick={() => call("rejected", `/admin/verification-requests/${v.id}/review`, { decision: "rejected", note }, "Request not approved")}>Reject</Button>
                <Button icon={<BadgeCheck className="size-4" aria-hidden />} loading={busy === "verified"} disabled={note.trim().length < 5}
                  onClick={() => call("verified", `/admin/verification-requests/${v.id}/review`, { decision: "verified", note }, `${b.name}: ${v.label}`)}>Approve</Button>
              </div>
            ) : (
              <Button variant="danger" className="w-full" loading={busy === "revoke"} disabled={note.trim().length < 5}
                onClick={() => { if (window.confirm(`Remove "${v.label}" from ${b.name}? The business will be notified.`)) void call("revoke", `/admin/verification-requests/${v.id}/revoke`, { note }, "Check removed"); }}>Remove this check</Button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
