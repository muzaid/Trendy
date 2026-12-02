"use client";

import { COUNTRIES } from "@vybe/domain";
import clsx from "clsx";
import { BadgeCheck, CircleDashed, Clock, MailCheck, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { EvidencePicker, type Evidence } from "@/components/support/evidence-picker";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { useCountryName } from "@/components/i18n/provider";

export interface LevelState {
  level: "contact" | "identity" | "registration" | "campaign";
  label: string; verifies: string; doesNotVerify: string; method: string; validDays: number;
  status: "verified" | "pending" | "expired" | "rejected" | "revoked" | "none";
  verifiedAt: string | null; expiresAt: string | null;
  pending: { id: string; createdAt: string; awaitingCode: boolean } | null;
  lastDecision: { status: string; note: string | null; at: string } | null;
  canRequest: boolean; blockedReason: string | null;
}

const STATUS: Record<LevelState["status"], { label: string; cls: string }> = {
  verified: { label: "Verified", cls: "bg-success-500/10 text-success-500" },
  pending: { label: "In review", cls: "bg-warning-500/15 text-warning-500" },
  expired: { label: "Expired", cls: "bg-ink-500/15 text-ink-600" },
  rejected: { label: "Not approved", cls: "bg-danger-500/15 text-danger-500" },
  revoked: { label: "Removed", cls: "bg-danger-500/15 text-danger-500" },
  none: { label: "Not verified", cls: "bg-ink-500/10 text-ink-600" },
};

export function VerificationLevels({ businessId, levels, contactEmail, canManage }: { businessId: string; levels: LevelState[]; contactEmail: string | null; canManage: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {levels.map((l) => <LevelCard key={l.level} businessId={businessId} l={l} contactEmail={contactEmail} canManage={canManage} />)}
    </div>
  );
}

function LevelCard({ businessId, l, contactEmail, canManage }: { businessId: string; l: LevelState; contactEmail: string | null; canManage: boolean }) {
  const s = STATUS[l.status];
  const renew = l.status === "verified" && l.canRequest;
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <span className={clsx("grid size-10 shrink-0 place-items-center rounded-xl", l.status === "verified" ? "bg-success-500/10 text-success-500" : "bg-ink-100 text-ink-600")}>
          {l.status === "verified" ? <BadgeCheck className="size-5" aria-hidden /> : l.status === "pending" ? <Clock className="size-5" aria-hidden /> : <CircleDashed className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-ink-950"><Tr>{String(l.label ?? "")}</Tr></h2>
            <span className={clsx("rounded-full px-2.5 py-0.5 text-xs font-semibold", s.cls)}><Tr>{String(s.label ?? "")}</Tr></span>
          </div>
          <p className="mt-1 text-sm text-ink-700"><strong><Tr>{"Verifies:"}</Tr></strong> <Tr>{l.verifies}</Tr></p>
          <p className="mt-0.5 text-sm text-ink-600"><strong><Tr>{"Doesn't verify:"}</Tr></strong> <Tr>{l.doesNotVerify}</Tr></p>
          <p className="mt-2 text-xs text-ink-600">
            <Tr>{l.method === "email_code" ? "Checked with a code emailed to your contact address." : "Manual document review by VYBE staff."}</Tr>{" "}<Tr>{"Valid for"}</Tr>{" "}{Math.round(l.validDays / 365)}{" "}<Tr>{"year"}</Tr>{l.validDays > 365 ? "s" : ""}.
            {l.expiresAt && <>{" "}<Tr>{"Expires"}</Tr>{" "}<LocalTime iso={l.expiresAt} style="date" />.</>}
          </p>
          {l.lastDecision && l.status !== "verified" && l.lastDecision.note && (
            <p className="mt-2 rounded-xl bg-ink-50 p-3 text-sm text-ink-700"><strong><Tr>{"VYBE's note:"}</Tr></strong> {l.lastDecision.note}</p>
          )}
          {(l.status === "rejected" || l.status === "revoked") && (
            <p className="mt-2 text-xs text-ink-600"><Tr>{"You can fix the issue and request again, or"}</Tr>{" "}<Link href={`/support?new=account`} className="underline"><Tr>{"appeal through Help & support"}</Tr></Link>.</p>
          )}
        </div>
      </div>
      {canManage && (l.pending?.awaitingCode || l.canRequest || (l.blockedReason && l.status !== "verified")) && (
        <div className="mt-4 border-t border-ink-100 pt-4">
          {l.pending?.awaitingCode ? <ContactCode businessId={businessId} email={contactEmail} />
            : l.canRequest ? <RequestForm businessId={businessId} l={l} contactEmail={contactEmail} renew={renew} />
              : l.blockedReason && l.status !== "verified" ? <p className="text-sm text-ink-600">{l.blockedReason}</p> : null}
        </div>
      )}
    </Panel>
  );
}

function useSubmit(businessId: string) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function submit(path: string, body: object, ok: string) {
    setBusy(true);
    setErrors({});
    try {
      await api(`/businesses/${businessId}${path}`, { method: "POST", body });
      toast("success", ok);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fieldErrors());
      toast("error", e instanceof ApiError ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }
  return { busy, errors, submit };
}

function ContactCode({ businessId, email }: { businessId: string; email: string | null }) {
  const [code, setCode] = useState("");
  const { busy, errors, submit } = useSubmit(businessId);
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit("/verification/contact/confirm", { code }, "Contact verified"); }} className="flex flex-wrap items-end gap-3">
      <Field tone="light" label={`Code sent to ${email ?? "your contact email"}`} error={errors.code} className="w-48">
        {(p) => <Input {...p} tone="light" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />}
      </Field>
      <Button type="submit" loading={busy} disabled={code.length !== 6} icon={<MailCheck className="size-4" aria-hidden />}><Tr>{"Confirm"}</Tr></Button>
    </form>
  );
}

function RequestForm({ businessId, l, contactEmail, renew }: { businessId: string; l: LevelState; contactEmail: string | null; renew: boolean }) {
  const tr = useTr();
  const countryLabel = useCountryName();
  const { busy, errors, submit } = useSubmit(businessId);
  const [docs, setDocs] = useState<Evidence[]>([]);
  const [f, setF] = useState({ fullName: "", documentType: "passport", legalName: "", registrationNumber: "", registrationCountry: "", contactPhone: "", purpose: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const verb = renew ? "Renew" : "Request";

  if (l.level === "contact") {
    if (!contactEmail) return <p className="text-sm text-ink-600"><Tr>{"Add a contact email in"}</Tr>{" "}<Link href={`/studio/${businessId}/profile`} className="underline"><Tr>{"Business profile"}</Tr></Link>{" "}<Tr>{"first."}</Tr></p>;
    return (
      <div className="space-y-2">
        <p className="text-sm text-ink-700"><Tr>{"We'll email a 6-digit code to"}</Tr>{" "}<strong className="break-all">{contactEmail}</strong>.</p>
        <Button loading={busy} onClick={() => submit("/verification", { level: "contact" }, `Code sent to ${contactEmail}`)}><Tr>{renew ? "Renew" : "Send code"}</Tr></Button>
      </div>
    );
  }
  const body =
    l.level === "identity" ? { level: "identity", fullName: f.fullName, documentType: f.documentType, documentAssetIds: docs.map((d) => d.id) }
      : l.level === "registration" ? { level: "registration", legalName: f.legalName, registrationNumber: f.registrationNumber, registrationCountry: f.registrationCountry, documentAssetIds: docs.map((d) => d.id) }
        : { level: "campaign", contactPhone: f.contactPhone, purpose: f.purpose };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit("/verification", body, "Sent for review"); }} className="space-y-3">
      {l.level === "identity" && (
        <>
          <Field tone="light" label={tr("Full legal name")} error={errors.fullName}>{(p) => <Input {...p} tone="light" value={f.fullName} onChange={set("fullName")} />}</Field>
          <Field tone="light" label={tr("Document")}>{(p) => <Select {...p} tone="light" value={f.documentType} onChange={set("documentType")}><option value="passport">{tr("Passport")}</option><option value="national_id">{tr("National ID card")}</option><option value="driving_licence">{tr("Driving licence")}</option></Select>}</Field>
        </>
      )}
      {l.level === "registration" && (
        <>
          <Field tone="light" label={tr("Registered legal name")} error={errors.legalName}>{(p) => <Input {...p} tone="light" value={f.legalName} onChange={set("legalName")} />}</Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field tone="light" label={tr("Registration number")} error={errors.registrationNumber}>{(p) => <Input {...p} tone="light" value={f.registrationNumber} onChange={set("registrationNumber")} />}</Field>
            <Field tone="light" label={tr("Country of registration")} error={errors.registrationCountry}>{(p) => (
              <Select {...p} tone="light" value={f.registrationCountry} onChange={set("registrationCountry")}>
                <option value="">{tr("Choose…")}</option>
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{countryLabel(c.code)}</option>)}
              </Select>
            )}</Field>
          </div>
        </>
      )}
      {(l.level === "identity" || l.level === "registration") && (
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink-800"><Tr>{l.level === "identity" ? "Photo of the document" : "Registration certificate or extract"}</Tr></p>
          <EvidencePicker value={docs} onChange={setDocs} max={3} tone="light" businessId={businessId} />
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-ink-600"><ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /><Tr>{"Only your team and VYBE reviewers can see these. Cover any numbers you don't need to share (for example, a passport's machine-readable zone)."}</Tr></p>
          {errors.documentAssetIds && <p className="text-[13px] font-medium text-danger-500" role="alert">{errors.documentAssetIds}</p>}
        </div>
      )}
      {l.level === "campaign" && (
        <>
          <Field tone="light" label={tr("Phone number for campaign and prize issues")} error={errors.contactPhone}>{(p) => <Input {...p} tone="light" type="tel" value={f.contactPhone} onChange={set("contactPhone")} />}</Field>
          <Field tone="light" label={tr("What will you run?")} hint={tr("For example: monthly giveaways with physical prizes shipped in the UAE.")} error={errors.purpose}>{(p) => <Textarea {...p} tone="light" rows={3} value={f.purpose} onChange={set("purpose")} />}</Field>
        </>
      )}
      <Button type="submit" loading={busy}>{verb} {l.label.toLowerCase()}</Button>
    </form>
  );
}
