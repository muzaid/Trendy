import { Compass } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { Tr } from "@/components/i18n/tr";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-5 text-center">
      <div>
        <div className="mb-10 flex justify-center"><Logo /></div>
        <Compass className="mx-auto size-10 text-volt-400" aria-hidden />
        <h1 className="mt-5 font-display text-4xl font-bold"><Tr>{"We couldn't find that"}</Tr></h1>
        <p className="mt-3 text-ink-300"><Tr>{"The page may have moved, or you may not have access to it."}</Tr></p>
        <div className="mt-8 flex justify-center gap-3">
          <ButtonLink href="/"><Tr>{"Back to VYBE"}</Tr></ButtonLink>
          <ButtonLink href="/me" variant="secondary"><Tr>{"Your profile"}</Tr></ButtonLink>
        </div>
      </div>
    </main>
  );
}
