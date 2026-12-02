"use client";

import { COUNTRIES, DISPUTE_REASONS, formatMoney, getCountry, ordinal } from "@vybe/domain";
import clsx from "clsx";
import { AlertTriangle, BadgeCheck, Copy, Eye, EyeOff, Gift, LifeBuoy, Mail, MapPin, PackageCheck, ScrollText, ShieldCheck, Trophy, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Countdown } from "@/components/competition/countdown";
import { Timeline } from "@/components/fulfillment/timeline";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { labelTone, METHOD_LABEL, type MyReward } from "@/lib/fulfillment-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";
import { CountryList, CountryName } from "@/components/i18n/country";
import { fill } from "@/lib/i18n";
import { useCountryName } from "@/components/i18n/provider";

const TONE: Record<ReturnType<typeof labelTone>, string> = {
  success: "bg-success-500/15 text-success-500 ring-success-500/30",
  warning: "bg-gold-400/15 text-gold-400 ring-gold-500/30",
  danger: "bg-danger-500/10 text-danger-500 ring-danger-500/30",
  info: "bg-info-500/15 text-info-500 ring-info-500/30",
  neutral: "bg-white/10 text-ink-300 ring-white/10",
};

export function LabelPill({ label }: { label: MyReward["label"] }) {
  return <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1", TONE[labelTone(label)])}><Tr>{label}</Tr></span>;
}

function title(r: MyReward, tr: (s: string) => string = (s) => s) {
  if (r.prize) return `${tr(r.prize.kind === "rank" ? `${ordinal(r.prize.rank ?? 0)} place` : r.prize.awardName ?? "")}: ${r.prize.title}`;
  return r.reward?.title ?? tr("Reward");
}

type DialogKind = { kind: "claim" | "dispute" | "privacy"; reward: MyReward } | null;

export function RewardsWallet({ rewards, account, openCount }: { rewards: MyReward[]; account: { email: string; country: string }; openCount: number }) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const close = () => setDialog(null);
  return (
    <>
      <p className="mt-6 text-sm text-ink-400">{openCount}{" "}<Tr>{"open ·"}</Tr>{" "}{rewards.length - openCount}{" "}<Tr>{"finished"}</Tr></p>
      <ul className="mt-3 space-y-5">
        {rewards.map((r) => <RewardItem key={r.id} r={r} onOpen={(kind) => setDialog({ kind, reward: r })} />)}
      </ul>
      {dialog?.kind === "claim" && <ClaimDialog r={dialog.reward} account={account} onClose={close} />}
      {dialog?.kind === "dispute" && <DisputeDialog r={dialog.reward} onClose={close} />}
      {dialog?.kind === "privacy" && <PrivacyDialog r={dialog.reward} onClose={close} />}
    </>
  );
}

function RewardItem({ r, onOpen }: { r: MyReward; onOpen: (k: "claim" | "dispute" | "privacy") => void }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const isPrize = r.kind === "prize";
  const value = r.prize ? formatMoney(r.prize.valueMinor, r.competition.currency) : r.reward ? formatMoney(r.reward.unitValueMinor, r.competition.currency) : null;

  async function confirm() {
    setBusy(true);
    try {
      await api(`/fulfillment/${r.id}/confirm-receipt`, { method: "POST" });
      toast("success", tr("Thanks — marked as received."));
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't confirm");
    } finally { setBusy(false); }
  }

  return (
    <li className={clsx("overflow-hidden rounded-3xl ring-1", isPrize ? "bg-gradient-to-br from-gold-400/[0.07] to-transparent ring-gold-500/25" : "bg-white/[0.03] ring-white/10")}>
      <div className="flex flex-wrap items-start gap-4 p-5">
        <span className={clsx("grid size-12 shrink-0 place-items-center rounded-2xl", isPrize ? "bg-gold-400/15 text-gold-400" : "bg-volt-400/10 text-volt-400")}>
          {isPrize ? <Trophy className="size-6" aria-hidden /> : <Gift className="size-6" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <LabelPill label={r.label} />
            {r.overdue && <span className="inline-flex items-center gap-1 rounded-full bg-danger-500/15 px-2.5 py-0.5 text-xs font-semibold text-danger-500 ring-1 ring-danger-500/30"><AlertTriangle className="size-3" aria-hidden /><Tr>{"Late"}</Tr></span>}
          </div>
          <h2 className="mt-2 font-display text-lg font-semibold"><bdi>{title(r, tr)}</bdi></h2>
          <p className="text-sm text-ink-400">
            <Link href={`/c/${r.competition.id}`} className="hover:underline"><bdi>{r.competition.title}</bdi></Link>{" "}<Tr>{"· from"}</Tr>{" "}<Link href={`/b/${r.business.slug}`} className="hover:underline"><bdi>{r.business.name}</bdi></Link>
            {value && <>{" "}<Tr>{"· worth"}</Tr>{" "}{value}</>} · <Tr>{METHOD_LABEL[r.method] ?? r.method}</Tr>
          </p>
        </div>
      </div>

      <div className="border-t border-white/10 px-5 py-4">
        <StatusBlock r={r} showCode={showCode} setShowCode={setShowCode} />
        <div className="mt-4 flex flex-wrap gap-2">
          {r.status === "claim_pending" && <Button size="sm" variant={isPrize ? "gold" : "primary"} onClick={() => onOpen("claim")}><Tr>{"Claim"}</Tr>{" "}<Tr>{isPrize ? "prize" : "reward"}</Tr></Button>}
          {["claimed", "preparing", "shipped", "delivered"].includes(r.status) && <Button size="sm" variant="primary" icon={<PackageCheck className="size-4" aria-hidden />} loading={busy} onClick={confirm}><Tr>{"I received it"}</Tr></Button>}
          {r.canDispute && <Button size="sm" variant="secondary" icon={<AlertTriangle className="size-4" aria-hidden />} onClick={() => onOpen("dispute")}><Tr>{"Report a problem"}</Tr></Button>}
          {r.publication && <Button size="sm" variant="ghost" className="text-ink-200" icon={r.publication.consent ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />} onClick={() => onOpen("privacy")}>
            <Tr>{r.publication.consent ? "Listed in Winners Center" : "Hidden from Winners Center"}</Tr>
          </Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 px-5 py-3 text-xs text-ink-300">
        <span className="flex items-center gap-1.5"><Mail className="size-3.5" aria-hidden /><Tr>{"Issued by"}</Tr>{" "}<bdi>{r.business.name}</bdi>{r.business.verified && <BadgeCheck className="size-3.5 text-info-500" aria-label={tr("Verified business")} />}
          {r.business.contactEmail && <> · <a href={`mailto:${r.business.contactEmail}`} className="underline hover:text-white">{r.business.contactEmail}</a></>}
          {r.business.websiteUrl && <> · <a href={r.business.websiteUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-white"><Tr>{"Website"}</Tr></a></>}
        </span>
        <Link href={r.competition.rulesUrl} className="flex items-center gap-1.5 underline hover:text-white"><ScrollText className="size-3.5" aria-hidden /><Tr>{"Official rules v"}</Tr>{r.competition.rulesVersion}</Link>
        <Link href={`/support?new=prize&prize=${r.id}`} className="flex items-center gap-1.5 underline hover:text-white"><LifeBuoy className="size-3.5" aria-hidden /><Tr>{"Get help with this prize"}</Tr></Link>
        {r.prize?.prizeType === "cash" && <Link href="/me/earnings" className="flex items-center gap-1.5 underline hover:text-white"><Wallet className="size-3.5" aria-hidden /><Tr>{"Recorded in Earnings"}</Tr></Link>}
      </div>

      <details className="group border-t border-white/10">
        <summary className="cursor-pointer list-none px-5 py-3 text-sm font-semibold text-ink-300 hover:text-white">
          <span className="group-open:hidden"><Tr>{"Show history ("}</Tr>{r.events.length})</span><span className="hidden group-open:inline"><Tr>{"Hide history"}</Tr></span>
        </summary>
        <div className="px-5 pb-5"><Timeline events={r.events} /></div>
      </details>
    </li>
  );
}

function StatusBlock({ r, showCode, setShowCode }: { r: MyReward; showCode: boolean; setShowCode: (v: boolean) => void }) {
  const tr = useTr();
  const toast = useToast();
  switch (r.status) {
    case "claim_pending":
      if (r.method === "payout") return <p className="text-sm text-ink-200"><Tr>{"Claim by"}</Tr>{" "}<strong><LocalTime iso={r.claimDeadline} /></strong><Tr>{". VYBE can't pay cash prizes yet (no payment provider is connected):"}</Tr>{" "}<bdi>{r.business.name}</bdi>{" "}<Tr>{"pays you directly. It's recorded as pending in your Earnings until you confirm you received it."}</Tr></p>;
      return <p className="text-sm text-ink-200"><Tr>{"Claim by"}</Tr>{" "}<strong><LocalTime iso={r.claimDeadline} /></strong> <span className="text-ink-400">(<Countdown to={r.claimDeadline} compact onDone="closing now" />{" "}<Tr>{"left)"}</Tr></span><Tr>{". Unclaimed prizes pass to the next eligible entrant under the competition rules."}</Tr></p>;
    case "claimed":
    case "preparing":
      return <p className="text-sm text-ink-200"><Tr>{r.status === "preparing" ? "The sponsor is preparing your prize." : "Claimed — the sponsor has been told."}</Tr> {r.dueAt && <><Tr>{"Promised by"}</Tr>{" "}<strong><LocalTime iso={r.dueAt} style="date" /></strong>.</>} {r.mine?.shipping && <span className="text-ink-400"><Tr>{"Shipping to"}</Tr>{" "}{r.mine.shipping.city}, <CountryName code={r.mine.shipping.country} />.</span>}</p>;
    case "shipped":
      return <p className="flex flex-wrap items-center gap-1.5 text-sm text-ink-200"><Truck className="size-4 text-info-500" aria-hidden />{" "}<Tr>{"Shipped with"}</Tr>{" "}{r.carrier}{" "}<Tr>{"· tracking"}</Tr>{" "}<code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">{r.trackingNumber}</code></p>;
    case "delivered":
    case "closed":
      return (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-1.5 text-ink-200">
            {r.evidenceLevel && r.evidenceLevel !== "sponsor_reported" ? <BadgeCheck className="size-4 text-success-500" aria-hidden /> : <ShieldCheck className="size-4 text-gold-400" aria-hidden />}
            <Tr>{r.status === "closed" ? "Completed" : "Delivered"}</Tr>{r.deliveredAt && <>{" "}<Tr>{"on"}</Tr>{" "}<LocalTime iso={r.deliveredAt} style="date" /></>}
            {r.evidenceLevel === "sponsor_reported" && <span className="text-ink-400">{" "}<Tr>{"— reported by the sponsor. Confirm it if you got it."}</Tr></span>}
            {r.evidenceLevel === "provider_confirmed" && <span className="text-ink-400">{" "}<Tr>{"— confirmed by the carrier."}</Tr></span>}
          </p>
          {r.mine?.code && (
            <div className="rounded-2xl bg-ink-950/60 p-4 ring-1 ring-white/10">
              <p className="text-xs font-semibold tracking-wide text-ink-400 uppercase"><Tr>{"Your code — only you can see this"}</Tr></p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg bg-white/10 px-3 py-1.5 font-mono text-base tracking-wider">{showCode ? r.mine.code : "•".repeat(Math.min(r.mine.code.length, 16))}</code>
                <Button size="sm" variant="ghost" className="text-ink-200" onClick={() => setShowCode(!showCode)}><Tr>{showCode ? "Hide" : "Reveal"}</Tr></Button>
                <Button size="sm" variant="ghost" className="text-ink-200" icon={<Copy className="size-3.5" aria-hidden />} onClick={async () => { if (await copyText(r.mine!.code!)) toast("success", tr("Code copied")); else toast("error", tr("Couldn't copy the code")); }}><Tr>{"Copy"}</Tr></Button>
              </div>
              {r.mine.codeInstructions && <p className="mt-2 text-xs text-ink-300">{r.mine.codeInstructions}</p>}
            </div>
          )}
        </div>
      );
    case "disputed":
      return <p className="text-sm text-ink-200"><strong className="text-danger-500"><Tr>{"Under review."}</Tr></strong>{" "}<Tr>{"You reported:"}</Tr>{" "}{DISPUTE_REASONS[r.dispute?.reason as keyof typeof DISPUTE_REASONS] ?? r.dispute?.reason}<Tr>{". VYBE reviews the evidence from you and the sponsor; the sponsor can't close this on their own."}</Tr></p>;
    case "expired":
      return <p className="text-sm text-ink-400"><Tr>{"The claim window closed on"}</Tr>{" "}<LocalTime iso={r.expiredAt ?? r.claimDeadline} style="date" /><Tr>{". Under the rules, this prize passed to the next eligible entrant."}</Tr></p>;
    default:
      return <p className="text-sm text-ink-400"><Tr>{"This prize was cancelled"}</Tr><Tr>{r.dispute?.resolution ? " after VYBE upheld your report" : ""}</Tr><Tr>{". Contact VYBE support about remedies."}</Tr></p>;
  }
}

// ───────────── Claim ─────────────

function ClaimDialog({ r, account, onClose }: { r: MyReward; account: { email: string; country: string }; onClose: () => void }) {
  const tr = useTr();
  const country = useCountryName();
  const router = useRouter();
  const toast = useToast();
  const ship = r.method === "shipping";
  const allowed = r.prize?.shipsTo ?? r.competition.countries;
  const [f, setF] = useState({ fullName: "", line1: "", line2: "", city: "", region: "", postalCode: "", country: allowed.includes(account.country) ? account.country : allowed[0] ?? "", phone: "", email: account.email, note: "", confirm: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/fulfillment/${r.id}/claim`, {
        method: "POST",
        body: {
          confirmEligible: f.confirm || undefined,
          ...(ship ? { shipping: { fullName: f.fullName, line1: f.line1, line2: f.line2, city: f.city, region: f.region, postalCode: f.postalCode, country: f.country, phone: f.phone } } : {}),
          ...(r.method === "digital_code" || r.method === "email_voucher" ? { deliveryEmail: f.email } : {}),
          ...(f.note ? { note: f.note } : {}),
        },
      });
      toast("success", tr("Claimed! The sponsor has been notified."));
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = err.fieldErrors();
        setErrors(Object.fromEntries(Object.entries(fe).map(([k, v]) => [k.replace(/^shipping\./, ""), v])));
        if (!Object.keys(fe).length) toast("error", err.message);
      } else toast("error", tr("Couldn't claim — try again"));
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={`${tr("Claim")}: ${title(r, tr)}`} variant="sheet">
      <form onSubmit={submit} className="space-y-4 p-5" noValidate>
        {ship ? (
          <>
            <p className="text-sm text-ink-300"><Tr>{"Where should"}</Tr>{" "}<bdi>{r.business.name}</bdi>{" "}<Tr>{"send it? Your address is encrypted and only shown to the sponsor's fulfilment team. It's deleted 30 days after delivery is complete."}</Tr></p>
            <Field label={tr("Full name")} error={errors.fullName}>{(p) => (<Input {...p} value={f.fullName} onChange={set("fullName")} autoComplete="name" invalid={!!errors.fullName} required />)}</Field>
            <Field label={tr("Address line 1")} error={errors.line1}>{(p) => (<Input {...p} value={f.line1} onChange={set("line1")} autoComplete="address-line1" invalid={!!errors.line1} required />)}</Field>
            <Field label={tr("Address line 2")} optional>{(p) => (<Input {...p} value={f.line2} onChange={set("line2")} autoComplete="address-line2" />)}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={tr("City")} error={errors.city}>{(p) => (<Input {...p} value={f.city} onChange={set("city")} autoComplete="address-level2" invalid={!!errors.city} required />)}</Field>
              <Field label={tr("Postal code")} optional error={errors.postalCode}>{(p) => (<Input {...p} value={f.postalCode} onChange={set("postalCode")} autoComplete="postal-code" />)}</Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={tr("State / region")} optional>{(p) => (<Input {...p} value={f.region} onChange={set("region")} autoComplete="address-level1" />)}</Field>
              <Field label={tr("Country")} error={errors.country} hint={fill(tr("Ships to {countries}"), { countries: country.list(allowed) })}>
                {(p) => (<Select {...p} value={f.country} onChange={set("country")} invalid={!!errors.country}>
                  {COUNTRIES.filter((c) => allowed.includes(c.code)).map((c) => <option key={c.code} value={c.code}><bdi>{c.name}</bdi></option>)}
                </Select>)}
              </Field>
            </div>
            <Field label={tr("Phone for the courier")} optional error={errors.phone}>{(p) => (<Input {...p} value={f.phone} onChange={set("phone")} type="tel" autoComplete="tel" invalid={!!errors.phone} />)}</Field>
          </>
        ) : r.method === "payout" ? (
          <>
            <p className="text-sm text-ink-300"><bdi>{r.business.name}</bdi>{" "}<Tr>{"pays this prize to you directly; VYBE doesn't handle the money. Claiming tells them you want it. Don't share bank details here — agree how to be paid with the sponsor"}</Tr>{r.business.contactEmail ? ` (${r.business.contactEmail})` : ""}.</p>
            <Field label={tr("Message to the sponsor")} optional>{(p) => (<Textarea {...p} value={f.note} onChange={set("note")} rows={3} />)}</Field>
          </>
        ) : r.method === "in_person" ? (
          <Field label={tr("Anything the sponsor should know?")} optional>{(p) => (<Textarea {...p} value={f.note} onChange={set("note")} rows={3} />)}</Field>
        ) : (
          <Field label={tr("Send the code to")} error={errors.deliveryEmail} hint={tr("Defaults to your account email. The code also appears here, visible only to you.")}>
            {(p) => (<Input {...p} type="email" value={f.email} onChange={set("email")} invalid={!!errors.deliveryEmail} />)}
          </Field>
        )}
        <Checkbox
          checked={f.confirm}
          onChange={(e) => setF((s) => ({ ...s, confirm: e.target.checked }))}
          error={errors.confirmEligible}
          label={<><Tr>{"I still meet the competition's eligibility rules (age, country, not affiliated with"}</Tr>{" "}<bdi>{r.business.name}</bdi><Tr>{"). VYBE re-checks this before releasing the prize."}</Tr></>}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}><Tr>{"Cancel"}</Tr></Button>
          <Button type="submit" variant="gold" loading={busy}><Tr>{"Claim"}</Tr>{" "}<Tr>{r.kind === "prize" ? "prize" : "reward"}</Tr></Button>
        </div>
      </form>
    </Dialog>
  );
}

// ───────────── Dispute ─────────────

function DisputeDialog({ r, onClose }: { r: MyReward; onClose: () => void }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = useState<keyof typeof DISPUTE_REASONS>(r.method === "shipping" ? "not_received" : "code_invalid");
  const [details, setDetails] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let evidenceAssetId: string | undefined;
      if (file) {
        const s = await api<{ asset: { id: string }; upload: { url: string } }>("/media/upload-sessions", { method: "POST", body: { kind: "image", mimeType: file.type, byteSize: file.size } });
        const res = await fetch(s.upload.url, { method: "PUT", headers: { "content-type": file.type }, body: file, credentials: "same-origin" });
        if (!res.ok) throw new ApiError(res.status, "upload", (await res.json().catch(() => null))?.error?.message ?? "Photo upload failed");
        evidenceAssetId = s.asset.id;
      }
      await api(`/fulfillment/${r.id}/dispute`, { method: "POST", body: { reason, details, evidenceAssetId } });
      toast("success", tr("Reported. VYBE will review it and keep you updated."));
      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fieldErrors().details ?? err.message) : "Couldn't send the report");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={tr("Report a problem")}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <p className="text-sm text-ink-300"><Tr>{"Your report goes to VYBE and the sponsor. The case stays open until VYBE reviews it — the sponsor can't mark it resolved on their own."}</Tr></p>
        <Field label={tr("What went wrong?")}>
          {(p) => (<Select {...p} value={reason} onChange={(e) => setReason(e.target.value as keyof typeof DISPUTE_REASONS)}>
            {Object.entries(DISPUTE_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>)}
        </Field>
        <Field label={tr("Details")} error={error ?? undefined}>{(p) => (<Textarea {...p} value={details} onChange={(e) => setDetails(e.target.value)} rows={4} minLength={10} maxLength={2000} required invalid={!!error} />)}</Field>
        <Field label={tr("Photo")} optional hint={tr("A photo of damage or an error message helps us resolve it faster.")}>
          {(p) => (<input {...p} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm text-ink-300 file:me-3 file:rounded-full file:border-0 file:bg-white/10 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink-100" />)}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}><Tr>{"Cancel"}</Tr></Button>
          <Button type="submit" variant="danger" loading={busy}><Tr>{"Send report"}</Tr></Button>
        </div>
      </form>
    </Dialog>
  );
}

// ───────────── Winners Center privacy ─────────────

function PrivacyDialog({ r, onClose }: { r: MyReward; onClose: () => void }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const p = r.publication!;
  const [consent, setConsent] = useState(p.consent);
  const [level, setLevel] = useState(p.locationLevel);
  const [regionId, setRegionId] = useState(p.regionId ?? "");
  const [media, setMedia] = useState(p.mediaPermission);
  const [regions, setRegions] = useState<{ id: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadRegions() {
    if (regions) return;
    const { data } = await api<{ data: { code: string; regions: { id: string; name: string }[] }[] }>("/countries");
    const ship = r.mine?.shipping?.country;
    const all = data.flatMap((c) => c.regions.map((x) => ({ ...x, country: c.code })));
    setRegions(ship ? all.filter((x) => x.country === ship) : all);
  }

  async function save() {
    setBusy(true);
    try {
      await api(`/me/winner-publications/${p.id}`, { method: "PATCH", body: { consent, locationLevel: consent ? level : "none", regionId: level === "region" ? regionId || null : null, mediaPermission: consent && media } });
      toast("success", consent ? "Listing updated" : "You're hidden from the Winners Center");
      onClose();
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't save");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title={tr("Winners Center privacy")}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-300"><Tr>{"You decide whether you appear in the public Winners Center and how much it shows. Hidden winners are never listed, searched or shown in country or region views."}</Tr></p>
        <Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)} label={tr("Show me as a winner (display name and prize)")} />
        <fieldset disabled={!consent} className="space-y-2 disabled:opacity-50">
          <legend className="mb-1 flex items-center gap-1.5 text-sm font-medium"><MapPin className="size-4" aria-hidden /><Tr>{"Location shown"}</Tr></legend>
          {(["none", "country", "region"] as const).map((l) => (
            <label key={l} className="flex items-center gap-2 text-sm">
              <input type="radio" name="loc" checked={level === l} onChange={() => { setLevel(l); if (l === "region") void loadRegions(); }} className="accent-volt-400" />
              <Tr>{l === "none" ? "Don't show my location" : l === "country" ? "Country only" : "Country and region"}</Tr>
            </label>
          ))}
          {level === "region" && (
            <Select value={regionId} onChange={(e) => setRegionId(e.target.value)} aria-label={tr("Region")}>
              <option value="">{regions ? "Choose your region" : "Loading regions…"}</option>
              {regions?.map((x) => <option key={x.id} value={x.id}><bdi>{x.name}</bdi></option>)}
            </Select>
          )}
          <div className="pt-2"><Checkbox checked={media} onChange={(e) => setMedia(e.target.checked)} label={tr("Show my winning video's thumbnail")} /></div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}><Tr>{"Cancel"}</Tr></Button>
          <Button onClick={save} loading={busy} disabled={consent && level === "region" && !regionId}><Tr>{"Save"}</Tr></Button>
        </div>
      </div>
    </Dialog>
  );
}
