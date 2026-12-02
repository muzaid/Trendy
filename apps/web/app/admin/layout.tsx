import { LogoMark } from "@/components/brand/logo";
import { notFound } from "next/navigation";
import Link from "next/link";
import { requireMe, serverApi } from "@/lib/server";
import { AdminNav } from "./nav";
import { LogoutButton } from "@/components/shell/logout-button";
import { StaffMfaGate } from "./mfa-gate";

export const metadata = { title: { default: "Admin", template: "%s · VYBE Admin" } };

/** Platform staff area. Non-staff get a 404 (the admin surface isn't discoverable). Staff MFA enforced when configured. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe("/admin/moderation");
  if (me.platformRole !== "moderator" && me.platformRole !== "admin") notFound();
  const mfa = await serverApi<{ enabled: boolean; requiredForStaff: boolean; verifiedForStaff: boolean }>("/me/mfa");
  const blocked = mfa.requiredForStaff && (!mfa.enabled || !mfa.verifiedForStaff);
  return (
    <div className="theme-light min-h-dvh">
      <header className="theme-dark bg-ink-950 text-white">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2">
          <Link href="/admin/moderation" className="flex items-center gap-2"><LogoMark size={26} /><span className="font-display font-extrabold">VYBE <span className="text-[10px] tracking-[0.2em] text-gold-400 uppercase">Trust &amp; Safety</span></span></Link>
          <AdminNav />
          <span className="ms-auto text-xs text-ink-400">{me.profile.displayName} ({me.platformRole}){!mfa.requiredForStaff && " · staff MFA not enforced (development)"}</span>
          <LogoutButton className="text-ink-200 hover:text-white" />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-5 py-8">
        {blocked ? <StaffMfaGate enrolled={mfa.enabled} /> : children}
      </main>
    </div>
  );
}
