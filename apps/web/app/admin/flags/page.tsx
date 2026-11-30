import { getMe, staffApi } from "@/lib/server";
import { FlagEditor, type FlagRow } from "./editor";

export const metadata = { title: "Feature flags" };

export default async function FlagsPage() {
  const [r, me] = await Promise.all([staffApi<{ data: FlagRow[] }>("/admin/flags"), getMe()]);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Feature flags</h1>
      <p className="mt-2 max-w-2xl text-ink-600">
        Turn features on in stages. <strong>Staff</strong> shows a feature only to VYBE staff; <strong>Percentage</strong> rolls it out to a stable share of signed-in people.
        Country and age rules still come from the country policy. Every change needs a reason and is audited.
        {me?.platformRole !== "admin" && " Only admins can change flags."}
      </p>
      <FlagEditor flags={r.data} canEdit={me?.platformRole === "admin"} />
    </>
  );
}
