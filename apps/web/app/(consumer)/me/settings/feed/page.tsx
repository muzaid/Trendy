import { notFound } from "next/navigation";
import Link from "next/link";
import { getFlags } from "@/lib/i18n/server";
import { requireMe, serverApi } from "@/lib/server";
import { FeedPrefs, type FeedPref } from "./prefs";

export const metadata = { title: "Your feed" };

export default async function FeedSettings() {
  const me = await requireMe("/me/settings/feed");
  if (!(await getFlags()).feed_controls) notFound();
  const { data } = await serverApi<{ data: FeedPref[] }>("/me/feed-preferences");
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold">Your feed</h1>
      <p className="mt-2 text-ink-300">
        For You is ranked by who you follow, the interests you chose, what you liked or saved recently, your country, and what&apos;s popular — balanced so no single business takes over.
        We don&apos;t infer sensitive traits, and we don&apos;t rank on watch time alone.
      </p>
      <section className="mt-8 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10" aria-labelledby="interests">
        <h2 id="interests" className="font-display text-lg font-semibold">Your interests</h2>
        <p className="mt-1 text-sm text-ink-300">{me.profile.interests.length ? `You chose ${me.profile.interests.length} interest${me.profile.interests.length > 1 ? "s" : ""}.` : "You haven't chosen any interests yet."} <Link href="/me/settings" className="underline">Change them in Settings</Link>.</p>
      </section>
      <FeedPrefs initial={data} />
    </div>
  );
}
