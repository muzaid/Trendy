import { Bookmark, Heart, MessageCircle, Send, Trophy } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Tr } from "@/components/i18n/tr";
import { getTr } from "@/lib/i18n/server";

/**
 * Illustrative product preview (static artwork, no real data). Shows how a business video
 * carries a competition card with ranked prizes AND the guaranteed participant reward.
 */
export async function PhonePreview() {
  const tr = await getTr();
  return (
    <figure className="relative mx-auto w-[300px] sm:w-[330px]" aria-label={tr("Illustrative preview of a VYBE competition video")}>
      <div className="absolute -inset-10 rounded-full bg-volt-400/20 blur-3xl" aria-hidden />
      <div className="relative aspect-[9/19] overflow-hidden rounded-[2.75rem] bg-ink-900 p-2.5 shadow-pop ring-1 ring-white/15">
        <div className="relative h-full overflow-hidden rounded-[2.2rem]">
          {/* "Video" scene: layered gradients evoking a warm kitchen shot */}
          <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_30%_20%,#ffb25b_0%,#d9542b_35%,#5a1830_70%,#1a0b1f_100%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(60%_40%_at_70%_60%,rgba(255,224,138,0.55),transparent_70%)] mix-blend-screen" />
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

          <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-4 text-[11px] font-semibold text-white/90">
            <span className="rounded-full bg-black/30 px-2.5 py-1 backdrop-blur"><Tr>{"For You"}</Tr></span>
            <span className="flex items-center gap-1 rounded-full bg-gold-400 px-2.5 py-1 text-ink-950">
              <Trophy className="size-3" aria-hidden />{" "}<Tr>{"Competition"}</Tr></span>
          </div>

          <div className="absolute end-3 bottom-40 flex flex-col items-center gap-4 text-white">
            {[Heart, MessageCircle, Bookmark, Send].map((Icon, i) => (
              <span key={i} className="grid size-10 place-items-center rounded-full bg-black/25 backdrop-blur">
                <Icon className="size-5" aria-hidden />
              </span>
            ))}
          </div>

          <div className="absolute inset-x-0 bottom-0 space-y-2.5 p-4">
            <div className="flex items-center gap-2 text-white">
              <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-gold-300 to-gold-500 font-display text-xs font-bold text-ink-950"><Tr>{"SS"}</Tr></span>
              <div className="leading-tight">
                <p className="flex items-center gap-1 text-[13px] font-semibold"><Tr>{"Saffron & Salt"}</Tr><svg viewBox="0 0 16 16" className="size-3.5" aria-hidden><circle cx="8" cy="8" r="8" fill="#C8FF3C" /><path d="m4.8 8.2 2.1 2.1 4.3-4.6" stroke="#080915" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>
                </p>
                <p className="text-[11px] text-white/70"><Tr>{"Dubai · Food & Drink"}</Tr></p>
              </div>
            </div>
            <p className="text-[12.5px] leading-snug text-white/90"><Tr>{"Show us your best za'atar flatbread 🔥 #SpiceChallenge"}</Tr></p>

            <div className="rounded-2xl bg-white/95 p-3 text-ink-900 shadow-card">
              <div className="flex items-center justify-between">
                <p className="font-display text-[13px] font-bold"><Tr>{"Spice Challenge"}</Tr></p>
                <span className="text-[10px] font-semibold text-ink-500"><Tr>{"Ends in 3 days"}</Tr></span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                {[["1st", "Chef's table for 4"], ["2nd", "Cooking class"], ["3rd", "Spice hamper"]].map(([r, p]) => (
                  <div key={r} className="rounded-lg bg-gold-400/15 px-1 py-1.5 ring-1 ring-gold-500/25">
                    <p className="text-[10px] font-extrabold text-gold-700">{r}</p>
                    <p className="text-[9.5px] leading-tight font-medium text-ink-700">{p}</p>
                  </div>
                ))}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-volt-400 px-2 py-1.5">
                <LogoMark size={14} />
                <p className="text-[10px] leading-tight font-semibold text-ink-950"><Tr>{"Every eligible finisher: free dessert voucher · cap 2,000"}</Tr></p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="sr-only"><Tr>{"Illustration only — not live data."}</Tr></figcaption>
    </figure>
  );
}
