"use client";

import { BUSINESS_ROLES, canAssignRole, canRemoveMember, inviteMemberSchema, ROLE_LABELS, ROLE_PERMISSIONS, type BusinessRole } from "@vybe/domain";
import { Crown, Mail, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Panel } from "@/components/studio/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import type { TeamMember } from "@/lib/types";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const ROLE_SUMMARY: Record<BusinessRole, string> = {
  owner: "Everything, including billing and ownership.",
  admin: "Everything except billing.",
  manager: "Content, catalog, campaigns, judging, fulfillment, broadcasts, inbox.",
  content_editor: "Publish and manage videos; view analytics.",
  support_agent: "Customer inbox and prize fulfillment.",
  analyst: "Read-only analytics.",
};

export function TeamManager({ businessId, businessName, members, myRole, canManage }: { businessId: string; businessName: string; members: TeamMember[]; myRole: BusinessRole; canManage: boolean }) {
  const tr = useTr();
  const router = useRouter();
  const toast = useToast();
  const assignable = BUSINESS_ROLES.filter((r) => canAssignRole(myRole, r));
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<BusinessRole>(assignable.at(-1) ?? "analyst");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const parsed = inviteMemberSchema.safeParse({ email, role });
    if (!parsed.success) { setInviteError(parsed.error.issues[0]?.message ?? "Check the email"); return; }
    setInviteError(null);
    setInviting(true);
    try {
      await api(`/businesses/${businessId}/members`, { method: "POST", body: parsed.data });
      toast("success", `Invitation sent to ${parsed.data.email}. They'll see it on their VYBE profile.`);
      setEmail("");
      router.refresh();
    } catch (err) {
      setInviteError(err instanceof ApiError ? err.message : "Could not send the invitation");
    } finally {
      setInviting(false);
    }
  }

  async function changeRole(m: TeamMember, next: BusinessRole) {
    setBusy(m.id);
    try {
      await api(`/businesses/${businessId}/members/${m.id}`, { method: "PATCH", body: { role: next } });
      toast("success", `${m.displayName} is now ${ROLE_LABELS[next]}`);
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Could not change role");
    } finally {
      setBusy(null);
    }
  }

  async function remove(m: TeamMember) {
    setBusy(m.id);
    try {
      await api(`/businesses/${businessId}/members/${m.id}`, { method: "DELETE" });
      if (m.isYou) {
        toast("success", `You left ${businessName}`);
        router.replace("/me");
      } else {
        toast("success", m.status === "invited" ? "Invitation cancelled" : `${m.displayName} was removed`);
      }
      router.refresh();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Could not remove");
    } finally {
      setBusy(null);
      setConfirmRemove(null);
    }
  }

  const active = members.filter((m) => m.status === "active");
  const pending = members.filter((m) => m.status === "invited");

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <Panel title={`${tr("Members")} (${active.length})`}>
          <ul className="divide-y divide-ink-100">
            {active.map((m) => {
              const manageable = canManage && !m.isYou && canRemoveMember(myRole, m.role);
              const roleOptions = BUSINESS_ROLES.filter((r) => r === m.role || canAssignRole(myRole, r, m.role));
              return (
                <li key={m.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                  <Avatar name={m.displayName} src={m.avatarUrl} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-semibold text-ink-900">
                      {m.displayName}
                      {m.isYou && <Badge><Tr>{"You"}</Tr></Badge>}
                      {m.role === "owner" && <Crown className="size-4 text-gold-500" aria-label={tr("Owner")} />}
                    </p>
                    <p className="truncate text-sm text-ink-500">@{m.handle}{m.email ? ` · ${m.email}` : ""}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {manageable && roleOptions.length > 1 ? (
                      <label className="w-48">
                        <span className="sr-only"><Tr>{"Role for"}</Tr>{" "}{m.displayName}</span>
                        <Select tone="light" className="h-10 text-sm" value={m.role} disabled={busy === m.id} onChange={(e) => changeRole(m, e.target.value as BusinessRole)}>
                          {roleOptions.map((r) => <option key={r} value={r}><Tr>{String(ROLE_LABELS[r] ?? "")}</Tr></option>)}
                        </Select>
                      </label>
                    ) : (
                      <Badge tone={m.role === "owner" ? "gold" : "neutral"}><Tr>{String(ROLE_LABELS[m.role] ?? "")}</Tr></Badge>
                    )}
                    {(manageable || (m.isYou && m.role !== "owner")) &&
                      (confirmRemove === m.id ? (
                        <span className="flex gap-1">
                          <Button size="sm" variant="danger" loading={busy === m.id} onClick={() => remove(m)}><Tr>{m.isYou ? "Leave" : "Remove"}</Tr></Button>
                          <Button size="sm" variant="ghost" className="text-ink-600" onClick={() => setConfirmRemove(null)}><Tr>{"Cancel"}</Tr></Button>
                        </span>
                      ) : (
                        <Button size="sm" variant="ghost" className="text-ink-600" onClick={() => setConfirmRemove(m.id)}><Tr>{m.isYou ? "Leave team" : "Remove"}</Tr></Button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        {pending.length > 0 && (
          <Panel title={`Pending invitations (${pending.length})`}>
            <ul className="divide-y divide-ink-100">
              {pending.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="grid size-10 place-items-center rounded-full bg-ink-100 text-ink-500"><Mail className="size-4" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink-900">{m.displayName}</p>
                    <p className="text-sm text-ink-500"><Tr>{"Invited as"}</Tr>{" "}<Tr>{String(ROLE_LABELS[m.role] ?? "")}</Tr></p>
                  </div>
                  {canManage && canRemoveMember(myRole, m.role) && (
                    <Button size="sm" variant="ghost" className="text-ink-600" loading={busy === m.id} onClick={() => remove(m)}><Tr>{"Cancel invite"}</Tr></Button>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>

      <div className="space-y-6">
        {canManage && assignable.length > 0 ? (
          <Panel title={tr("Invite a teammate")}>
            <form onSubmit={invite} noValidate className="space-y-4">
              <Field tone="light" label={tr("Their VYBE account email")} error={inviteError ?? undefined} hint={tr("They must already have a VYBE account. Email invitations arrive in M6.")}>
                {(p) => <Input tone="light" {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!inviteError} placeholder={tr("name@company.com")} />}
              </Field>
              <Field tone="light" label={tr("Role")} hint={ROLE_SUMMARY[role]}>
                {(p) => (
                  <Select tone="light" {...p} value={role} onChange={(e) => setRole(e.target.value as BusinessRole)}>
                    {assignable.map((r) => <option key={r} value={r}><Tr>{String(ROLE_LABELS[r] ?? "")}</Tr></option>)}
                  </Select>
                )}
              </Field>
              <Button type="submit" className="w-full" loading={inviting} icon={<UserPlus className="size-4" aria-hidden />}><Tr>{"Send invitation"}</Tr></Button>
            </form>
          </Panel>
        ) : (
          <Panel title={tr("Inviting teammates")}>
            <p className="text-sm text-ink-500"><Tr>{"Only owners and admins can invite or change team members."}</Tr></p>
          </Panel>
        )}
        <Panel title={tr("Roles at a glance")}>
          <dl className="space-y-3 text-sm">
            {BUSINESS_ROLES.map((r) => (
              <div key={r}>
                <dt className="font-semibold text-ink-900"><Tr>{String(ROLE_LABELS[r] ?? "")}</Tr> <span className="font-normal text-ink-400">· {ROLE_PERMISSIONS[r].length}{" "}<Tr>{"permissions"}</Tr></span></dt>
                <dd className="text-ink-500">{ROLE_SUMMARY[r]}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </div>
  );
}
