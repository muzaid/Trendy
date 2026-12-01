"use client";

import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Tr } from "@/components/i18n/tr";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-5 text-center">
      <div className="max-w-md">
        <TriangleAlert className="mx-auto size-10 text-gold-400" aria-hidden />
        <h1 className="mt-5 font-display text-3xl font-bold"><Tr>{"Something went wrong"}</Tr></h1>
        <p className="mt-3 text-ink-300"><Tr>{error.message.includes("API is not reachable") ? error.message : "We hit an unexpected error loading this page."}</Tr></p>
        {error.digest && <p className="mt-2 text-xs text-ink-500"><Tr>{"Reference:"}</Tr>{" "}{error.digest}</p>}
        <div className="mt-8 flex justify-center gap-3">
          <Button onClick={reset} icon={<RefreshCw className="size-4" aria-hidden />}><Tr>{"Try again"}</Tr></Button>
          <ButtonLink href="/" variant="secondary"><Tr>{"Home"}</Tr></ButtonLink>
        </div>
      </div>
    </main>
  );
}
