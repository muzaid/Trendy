"use client";

import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-5 text-center">
      <div className="max-w-md">
        <TriangleAlert className="mx-auto size-10 text-gold-400" aria-hidden />
        <h1 className="mt-5 font-display text-3xl font-bold">Something went wrong</h1>
        <p className="mt-3 text-ink-300">{error.message.includes("API is not reachable") ? error.message : "We hit an unexpected error loading this page."}</p>
        {error.digest && <p className="mt-2 text-xs text-ink-500">Reference: {error.digest}</p>}
        <div className="mt-8 flex justify-center gap-3">
          <Button onClick={reset} icon={<RefreshCw className="size-4" aria-hidden />}>Try again</Button>
          <ButtonLink href="/" variant="secondary">Home</ButtonLink>
        </div>
      </div>
    </main>
  );
}
