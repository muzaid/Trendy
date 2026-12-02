import { ConsumerNav } from "@/components/shell/consumer-nav";
import { AuthGateProvider } from "@/components/video/auth-gate";
import { normalizeOrder } from "@vybe/domain";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { getMe, serverApi } from "@/lib/server";

export default async function ConsumerLayout({ children }: { children: React.ReactNode }) {
  const [me, layout] = await Promise.all([
    getMe().catch(() => null),
    serverApi<{ primaryNav: string[] }>("/layout").catch(() => null), // falls back to the code order
  ]);
  return (
    <AuthGateProvider signedIn={!!me}>
      <div className={me?.accountType === "business" ? "min-h-dvh" : "min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0"}>
        <ConsumerNav hasStudio={(me?.memberships.length ?? 0) > 0} signedIn={!!me} business={me?.accountType === "business"} order={normalizeOrder("primaryNav", layout?.primaryNav)} />
        <main id="main">{children}</main>
        <InstallPrompt />
      </div>
    </AuthGateProvider>
  );
}
