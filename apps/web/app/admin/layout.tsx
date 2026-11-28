import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { requireMe } from "@/lib/server";

export const metadata = { title: { default: "Admin", template: "%s · VYBE Admin" } };

/** Platform staff area. Non-staff get a 404 (the admin surface isn't discoverable). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe("/admin/competitions");
  if (me.platformRole !== "moderator" && me.platformRole !== "admin") notFound();
  return (
    <div className="theme-light min-h-dvh">
      <header className="bg-ink-950 text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5">
          <Link href="/admin/competitions" className="flex items-center gap-2"><LogoMark size={26} /><span className="font-display font-extrabold">VYBE <span className="text-[10px] tracking-[0.2em] text-gold-400 uppercase">Trust &amp; Safety</span></span></Link>
          <nav className="ml-6 flex gap-1 text-sm whitespace-nowrap" aria-label="Admin">
            <Link href="/admin/competitions" className="rounded-full px-3 py-1.5 font-semibold hover:bg-white/10">Competition review</Link>
            <Link href="/admin/fulfillment" className="rounded-full px-3 py-1.5 font-semibold hover:bg-white/10">Prize fulfilment</Link>
            <span aria-disabled="true" title="Arrives in M7" className="cursor-not-allowed rounded-full px-3 py-1.5 text-ink-400">Reports · M7</span>
            <span aria-disabled="true" title="Arrives in M7" className="cursor-not-allowed rounded-full px-3 py-1.5 text-ink-400">Verification · M7</span>
          </nav>
          <span className="ml-auto text-xs text-ink-400">Signed in as {me.profile.displayName} ({me.platformRole})</span>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
