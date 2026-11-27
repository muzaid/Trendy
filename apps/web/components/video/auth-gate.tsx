"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

interface AuthGate {
  signedIn: boolean;
  /** Returns true when signed in; otherwise opens a sign-in prompt explaining `reason`. */
  require: (reason: string) => boolean;
}

const Ctx = createContext<AuthGate>({ signedIn: false, require: () => false });

export function AuthGateProvider({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const [reason, setReason] = useState<string | null>(null);
  const path = usePathname();
  const require = useCallback(
    (why: string) => {
      if (signedIn) return true;
      setReason(why);
      return false;
    },
    [signedIn],
  );
  return (
    <Ctx.Provider value={{ signedIn, require }}>
      {children}
      <Dialog open={!!reason} onClose={() => setReason(null)} title="Join VYBE">
        <div className="px-6 pt-6 pb-7 text-center">
          <LogoMark size={44} className="mx-auto" />
          <p className="mt-4 font-display text-xl font-semibold">{reason}</p>
          <p className="mt-2 text-sm text-ink-300">Create a free account or log in to follow businesses, save videos and join competitions.</p>
          <div className="mt-6 grid gap-2">
            <ButtonLink href={`/signup?next=${encodeURIComponent(path)}`}>Create account</ButtonLink>
            <ButtonLink href={`/login?next=${encodeURIComponent(path)}`} variant="secondary">Log in</ButtonLink>
          </div>
        </div>
      </Dialog>
    </Ctx.Provider>
  );
}

export const useAuthGate = () => useContext(Ctx);
