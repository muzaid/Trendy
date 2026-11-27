import { ConsumerNav } from "@/components/shell/consumer-nav";
import { AuthGateProvider } from "@/components/video/auth-gate";
import { getMe } from "@/lib/server";

export default async function ConsumerLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe().catch(() => null);
  return (
    <AuthGateProvider signedIn={!!me}>
      <div className="min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <ConsumerNav hasStudio={(me?.memberships.length ?? 0) > 0} signedIn={!!me} />
        <main id="main">{children}</main>
      </div>
    </AuthGateProvider>
  );
}
