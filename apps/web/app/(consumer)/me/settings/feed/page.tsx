import { notFound } from "next/navigation";
import Link from "next/link";
import { getFlags } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import { FeedPrefs, type FeedPref } from "./prefs";
import { Tr } from "@/components/i18n/tr";

export const metadata = { title: "Your feed" };

export default async function FeedSettings() {
  const me = await requireMe("/me/settings/feed");
  if (!(await getFlags()).feed_controls) notFound();
  const { data } = await serverApi<{ data: FeedPref[] }>("/me/feed-preferences");
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Your feed"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"For You is ranked by who you follow, the interests you chose, what you liked or saved recently, your country, and what's popular — balanced so no single business takes over. We don't infer sensitive traits, and we don't rank on watch time alone."}</Tr></p>
      <section className="mt-8 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10" aria-labelledby="interests">
        <h2 id="interests" className="font-display text-lg font-semibold"><Tr>{"Your interests"}</Tr></h2>
        <p className="mt-1 text-sm text-ink-300"><Tr>{me.profile.interests.length ? `You chose ${me.profile.interests.length} interest${me.profile.interests.length > 1 ? "s" : ""}.` : "You haven't chosen any interests yet."}</Tr> <Link href="/me/settings" className="underline"><Tr>{"Change them in Settings"}</Tr></Link>.</p>
      </section>
      <FeedPrefs initial={data} />
    </div>
  );
}
