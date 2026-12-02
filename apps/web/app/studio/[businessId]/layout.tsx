import { StudioSidebar } from "@/components/shell/studio-sidebar";
import { Alert } from "@/components/ui/feedback";
import { requireMe } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

export async function generateMetadata({ params }: { params: Promise<{ businessId: string }> }) {
  const ws = await loadWorkspace((await params).businessId);
  return { title: { default: `${ws.business.name} · Studio`, template: `%s · ${ws.business.name} · Studio` } };
}

export default async function StudioLayout({ children, params }: { children: React.ReactNode; params: Promise<{ businessId: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const me = await requireMe(`/studio/${businessId}`);
  const ws = await loadWorkspace(businessId);
  return (
    <div className="theme-light flex min-h-dvh flex-col lg:flex-row">
      <StudioSidebar businessId={businessId} name={ws.business.name} logoUrl={ws.business.logoUrl} role={ws.membership.role} multi={me.memberships.length > 1} />
      <main id="main" className="min-w-0 flex-1">
        {ws.business.status === "suspended" && (
          <div className="px-5 pt-5 sm:px-10">
            <Alert kind="danger" title={tr("This business is suspended")}><Tr>{"Your workspace is read-only while the suspension is reviewed. Analytics and the activity log remain available."}</Tr></Alert>
          </div>
        )}
        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-10 sm:py-10">{children}</div>
      </main>
    </div>
  );
}
