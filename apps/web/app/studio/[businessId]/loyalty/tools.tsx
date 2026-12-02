"use client";

import { loyaltyProgramSchema, loyaltyRewardSchema } from "@vybe/domain";
import { Gift, Plus, ScanLine, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { LocalTime } from "@/components/ui/local-time";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { LoyaltyProgramDto, LoyaltyRewardDto } from "@/lib/x2-types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const errorsOf = (issues: { path: PropertyKey[]; message: string }[]) => Object.fromEntries(issues.map((i) => [String(i.path[0]), i.message]));

/** Give points and accept reward codes. Each request carries a key, so double-taps never double-issue. */
export function Counter({ businessId, program }: { businessId: string; program: LoyaltyProgramDto }) {
  const tr = useTr();
  const toast = useToast();
  const router = useRouter();
  const [member, setMember] = useState("");
  const [reason, setReason] = useState<"visit" | "purchase" | "goodwill">("visit");
  const [points, setPoints] = useState(String(program.pointsPerVisit));
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ id: string; code: string; reward: string; member: string; status: string; expiresAt: string } | null>(null);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setBusy("issue");
    try {
      const r = await api<{ issued: number; balance: number; duplicate: boolean }>(`/businesses/${businessId}/loyalty/issue`, { method: "POST", body: { memberCode: member, reason, points: Number(points), requestKey: key } });
      toast("success", r.duplicate ? "Already given — no change." : `+${r.issued} points · balance ${r.balance}`);
      setMember(""); setKey(newKey()); router.refresh();
    } catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't give points"); }
    finally { setBusy(null); }
  }
  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    setBusy("lookup"); setFound(null);
    try { setFound((await api<{ redemption: NonNullable<typeof found> }>(`/businesses/${businessId}/loyalty/redemptions/lookup`, { method: "POST", body: { code } })).redemption); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Code not found"); }
    finally { setBusy(null); }
  }
  async function use() {
    if (!found) return;
    setBusy("use");
    try { await api(`/loyalty/redemptions/${found.id}/use`, { method: "POST" }); toast("success", `${found.reward}: accepted`); setFound({ ...found, status: "used" }); setCode(""); router.refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't accept"); }
    finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={issue} className="space-y-3">
        <p className="text-sm font-semibold text-ink-900"><Tr>{"Give points"}</Tr></p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px_110px]">
          <Field tone="light" label={tr("Member code")}>{(p) => <Input {...p} tone="light" value={member} onChange={(e) => setMember(e.target.value.toUpperCase())} placeholder="M-…" autoComplete="off" />}</Field>
          <Field tone="light" label={tr("For")}>{(p) => <Select {...p} tone="light" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}><option value="visit">{tr("Visit")}</option><option value="purchase">{tr("Purchase")}</option><option value="goodwill">{tr("Goodwill")}</option></Select>}</Field>
          <Field tone="light" label={tr("Points")}>{(p) => <Input {...p} tone="light" type="number" min={1} max={program.maxPointsPerIssue} value={points} onChange={(e) => setPoints(e.target.value)} />}</Field>
        </div>
        <p className="text-xs text-ink-600"><Tr>{"Up to"}</Tr>{" "}{program.maxPointsPerIssue}{" "}<Tr>{"points at a time,"}</Tr>{" "}{program.dailyLimitPerMember}<Tr>{"× per member per day. Every issue is logged."}</Tr></p>
        <Button type="submit" icon={<Plus className="size-4" aria-hidden />} loading={busy === "issue"} disabled={member.length < 6}><Tr>{"Give points"}</Tr></Button>
      </form>
      <form onSubmit={lookup} className="space-y-3 border-t border-ink-100 pt-5">
        <p className="text-sm font-semibold text-ink-900"><Tr>{"Accept a reward code"}</Tr></p>
        <div className="flex gap-2">
          <Input tone="light" aria-label={tr("Reward code")} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={tr("RW-…")} className="max-w-xs" />
          <Button type="submit" variant="outline-light" icon={<ScanLine className="size-4" aria-hidden />} loading={busy === "lookup"} disabled={code.length < 4}><Tr>{"Check"}</Tr></Button>
        </div>
        {found && (
          <div className="rounded-2xl bg-ink-50 p-4 text-sm ring-1 ring-ink-100" role="status">
            <p className="font-semibold text-ink-950">{found.reward} · {found.member}</p>
            <p className="text-ink-700"><Tr>{found.status === "issued" ? <><Tr>{"Valid until"}</Tr>{" "}<LocalTime iso={found.expiresAt} style="date" /></> : found.status === "used" ? "Already used" : "Expired"}</Tr></p>
            {found.status === "issued" && <Button size="sm" className="mt-2" icon={<Gift className="size-4" aria-hidden />} loading={busy === "use"} onClick={use}><Tr>{"Accept and mark used"}</Tr></Button>}
          </div>
        )}
      </form>
    </div>
  );
}

export function ProgramForm({ businessId, program, canEdit }: { businessId: string; program: LoyaltyProgramDto | null; canEdit: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({
    name: program?.name ?? "", status: program?.status ?? "active", pointsPerVisit: program?.pointsPerVisit ?? 10, pointsPerBooking: program?.pointsPerBooking ?? 0,
    maxPointsPerIssue: program?.maxPointsPerIssue ?? 100, dailyLimitPerMember: program?.dailyLimitPerMember ?? 2, birthdayPoints: program?.birthdayPoints ?? 0,
    inactivityExpiryDays: program?.inactivityExpiryDays ?? null as number | null, tiers: program?.tiers ?? [], terms: program?.terms ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const num = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: Number(e.target.value) || 0 });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsed = loyaltyProgramSchema.safeParse(v);
    if (!parsed.success) { setErrors(errorsOf(parsed.error.issues)); return; }
    setErrors({}); setSaving(true);
    try { await api(`/businesses/${businessId}/loyalty`, { method: "PUT", body: parsed.data }); toast("success", program ? "Program saved" : "Loyalty program created"); router.refresh(); }
    catch (err) { if (err instanceof ApiError) setErrors(err.fieldErrors()); toast("error", err instanceof ApiError ? err.message : "Couldn't save"); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} noValidate>
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field tone="light" label={tr("Program name")} error={errors.name}>{(p) => <Input {...p} tone="light" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder={tr("Saffron Circle")} />}</Field>
          <Field tone="light" label={tr("Status")}>{(p) => <Select {...p} tone="light" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value as "active" | "paused" })}><option value="active">{tr("Active")}</option><option value="paused">{tr("Paused (no earning or redeeming)")}</option></Select>}</Field>
          <Field tone="light" label={tr("Points per visit")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.pointsPerVisit} onChange={num("pointsPerVisit")} />}</Field>
          <Field tone="light" label={tr("Points per completed booking")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.pointsPerBooking} onChange={num("pointsPerBooking")} />}</Field>
          <Field tone="light" label={tr("Most points at once")}>{(p) => <Input {...p} tone="light" type="number" min={1} value={v.maxPointsPerIssue} onChange={num("maxPointsPerIssue")} />}</Field>
          <Field tone="light" label={tr("Times per member per day")}>{(p) => <Input {...p} tone="light" type="number" min={1} max={20} value={v.dailyLimitPerMember} onChange={num("dailyLimitPerMember")} />}</Field>
          <Field tone="light" label={tr("Birthday points")} hint={tr("Only for members who opt in")}>{(p) => <Input {...p} tone="light" type="number" min={0} value={v.birthdayPoints} onChange={num("birthdayPoints")} />}</Field>
          <Field tone="light" label={tr("Points expire after (days inactive)")} optional hint={tr("Blank = never")} error={errors.inactivityExpiryDays}>
            {(p) => <Input {...p} tone="light" type="number" min={30} value={v.inactivityExpiryDays ?? ""} onChange={(e) => setV({ ...v, inactivityExpiryDays: e.target.value ? Number(e.target.value) : null })} />}
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-ink-800"><Tr>{"Tiers"}</Tr>{" "}<span className="font-normal text-ink-500"><Tr>{"(optional, by lifetime points)"}</Tr></span></legend>
          <div className="mt-2 space-y-2">
            {v.tiers.map((t, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input tone="light" aria-label={tr("Tier name")} value={t.name} onChange={(e) => setV({ ...v, tiers: v.tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} className="h-9 max-w-40" />
                <Input tone="light" aria-label={tr("Lifetime points needed")} type="number" min={1} value={t.minLifetimePoints} onChange={(e) => setV({ ...v, tiers: v.tiers.map((x, j) => (j === i ? { ...x, minLifetimePoints: Number(e.target.value) || 1 } : x)) })} className="h-9 max-w-32" />
                <span className="text-xs text-ink-600"><Tr>{"points"}</Tr></span>
                <button type="button" aria-label={`Remove tier ${t.name}`} onClick={() => setV({ ...v, tiers: v.tiers.filter((_, j) => j !== i) })} className="rounded-full p-1.5 text-ink-500 hover:bg-ink-100"><Trash2 className="size-4" aria-hidden /></button>
              </div>
            ))}
            {v.tiers.length < 5 && <Button type="button" size="sm" variant="outline-light" onClick={() => setV({ ...v, tiers: [...v.tiers, { name: "", minLifetimePoints: 100 * (v.tiers.length + 1) }] })}><Tr>{"Add tier"}</Tr></Button>}
            {errors.tiers && <p className="text-[13px] font-medium text-danger-500" role="alert">{errors.tiers}</p>}
          </div>
        </fieldset>
        <Field tone="light" label={tr("Terms customers accept when joining")} error={errors.terms} hint={tr("How points are earned, when they expire, how rewards are redeemed. Points have no cash value.")}>
          {(p) => <Textarea {...p} tone="light" rows={4} value={v.terms} onChange={(e) => setV({ ...v, terms: e.target.value })} />}
        </Field>
        {canEdit && <Button type="submit" loading={saving}><Tr>{program ? "Save program" : "Create program"}</Tr></Button>}
      </fieldset>
    </form>
  );
}

export function Rewards({ businessId, rewards, tiers, canEdit }: { businessId: string; rewards: LoyaltyRewardDto[]; tiers: { name: string }[]; canEdit: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState({ title: "", description: "", costPoints: 50, validDays: 30, minTier: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const parsed = loyaltyRewardSchema.safeParse({ ...v, minTier: v.minTier || null });
    if (!parsed.success) { setErrors(errorsOf(parsed.error.issues)); return; }
    setErrors({}); setBusy("add");
    try { await api(`/businesses/${businessId}/loyalty/rewards`, { method: "POST", body: parsed.data }); toast("success", tr("Reward added")); setV({ ...v, title: "", description: "" }); router.refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't add"); }
    finally { setBusy(null); }
  }
  async function toggle(r: LoyaltyRewardDto) {
    setBusy(r.id);
    try { await api(`/loyalty/rewards/${r.id}`, { method: "PATCH", body: { active: !r.active } }); router.refresh(); }
    catch (err) { toast("error", err instanceof ApiError ? err.message : "Couldn't update"); }
    finally { setBusy(null); }
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-ink-100 text-sm">
        {rewards.length === 0 && <li className="py-2 text-ink-600"><Tr>{"No rewards yet."}</Tr></li>}
        {rewards.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1"><span className="font-semibold text-ink-950"><Tr>{String(r.title ?? "")}</Tr></span> <span className="text-ink-600">· {r.costPoints}{" "}<Tr>{"pts · valid"}</Tr>{" "}{r.validDays}{" "}<Tr>{"days"}</Tr>{r.minTier ? ` · ${r.minTier}+` : ""}</span></span>
            {canEdit && <Checkbox tone="light" label={tr("Offered")} checked={!!r.active} disabled={busy === r.id} onChange={() => toggle(r)} />}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form onSubmit={add} noValidate className="grid grid-cols-1 gap-3 border-t border-ink-100 pt-4 sm:grid-cols-2">
          <Field tone="light" label={tr("Reward")} error={errors.title}>{(p) => <Input {...p} tone="light" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder={tr("Free dessert")} />}</Field>
          <Field tone="light" label={tr("Cost (points)")} error={errors.costPoints}>{(p) => <Input {...p} tone="light" type="number" min={1} value={v.costPoints} onChange={(e) => setV({ ...v, costPoints: Number(e.target.value) || 0 })} />}</Field>
          <Field tone="light" label={tr("Code valid for (days)")}>{(p) => <Input {...p} tone="light" type="number" min={1} value={v.validDays} onChange={(e) => setV({ ...v, validDays: Number(e.target.value) || 1 })} />}</Field>
          <Field tone="light" label={tr("Who can redeem")}>{(p) => <Select {...p} tone="light" value={v.minTier} onChange={(e) => setV({ ...v, minTier: e.target.value })}><option value="">{tr("All members")}</option>{tiers.map((t) => <option key={t.name} value={t.name}>{t.name}{tr("and above")}</option>)}</Select>}</Field>
          <Field tone="light" label={tr("Description")} optional className="sm:col-span-2">{(p) => <Input {...p} tone="light" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />}</Field>
          <Button type="submit" className="sm:col-span-2" loading={busy === "add"}><Tr>{"Add reward"}</Tr></Button>
        </form>
      )}
    </div>
  );
}

export function Members({ businessId }: { businessId: string }) {
  const tr = useTr();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ id: string; memberCode: string; handle: string; name: string; points: number; tier: string | null; lastActivityAt: string }[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => { api<{ data: NonNullable<typeof rows> }>(`/businesses/${businessId}/loyalty/members${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => setRows(r.data)).catch(() => setRows([])); }, 250);
    return () => clearTimeout(t);
  }, [businessId, q]);
  return (
    <div>
      <Input tone="light" aria-label={tr("Search members")} placeholder={tr("Search name, handle or code")} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-3 divide-y divide-ink-100 text-sm">
        {rows === null ? <li className="py-2 text-ink-600"><Tr>{"Loading…"}</Tr></li> : rows.length === 0 ? <li className="py-2 text-ink-600"><Tr>{"No members found."}</Tr></li> : rows.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1"><span className="font-semibold text-ink-950">{m.name}</span> <span className="text-ink-600">@{m.handle} · <span className="font-mono">{m.memberCode}</span></span></span>
            {m.tier && <span className="rounded-full bg-gold-400/20 px-2 py-0.5 text-xs font-semibold text-ink-900">{m.tier}</span>}
            <span className="w-20 text-end font-semibold text-ink-950">{m.points}{" "}<Tr>{"pts"}</Tr></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
