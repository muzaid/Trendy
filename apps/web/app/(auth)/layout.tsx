import Link from "next/link";
import { Gift, PackageCheck, Trophy } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { LanguagePicker } from "@/components/i18n/language-settings";
import { Tr } from "@/components/i18n/tr";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-ink-900 lg:sticky lg:top-0 lg:block lg:h-dvh">
        <div className="bg-grid absolute inset-0 opacity-60" aria-hidden />
        <div className="absolute -top-32 -start-32 size-[520px] rounded-full bg-volt-400/15 blur-3xl" aria-hidden />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link href="/"><Logo /><span className="sr-only">{" "}<Tr>{"— home"}</Tr></span></Link>
          <div className="max-w-md">
            <h2 className="font-display text-4xl leading-tight font-bold text-balance"><Tr>{"Discover businesses you love. Compete. Get rewarded — for real."}</Tr></h2>
            <ul className="mt-10 space-y-4">
              {[
                [Trophy, "Ranked prizes for 1st, 2nd and 3rd place"],
                [Gift, "A guaranteed reward for every eligible finisher"],
                [PackageCheck, "Track every prize until it reaches you"],
              ].map(([Icon, text]) => {
                const I = Icon as typeof Trophy;
                return (
                  <li key={text as string} className="flex items-center gap-3 text-ink-200">
                    <span className="grid size-9 place-items-center rounded-xl bg-white/5 ring-1 ring-white/10"><I className="size-4 text-volt-400" aria-hidden /></span>
                    {text as string}
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-sm text-ink-500"><Tr>{"Development preview · demo data is fictional"}</Tr></p>
        </div>
      </aside>
      <main id="main" className="flex flex-col px-5 py-8 sm:px-10">
        <div className="flex items-center justify-between gap-4"><Link href="/" className="lg:invisible"><Logo /><span className="sr-only">{" "}<Tr>{"— home"}</Tr></span></Link><LanguagePicker /></div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">{children}</div>
      </main>
    </div>
  );
}
