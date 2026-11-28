import { staffApi } from "@/lib/server";
import { VerificationQueue, type Pending } from "./queue";

export const metadata = { title: "Business verification" };

export default async function VerificationPage() {
  const r = await staffApi<{ data: Pending[] }>("/admin/verification");
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Business verification</h1>
      <p className="mt-2 max-w-2xl text-ink-500">
        Verified means VYBE checked the business&apos;s identity — not an endorsement. Verification unlocks ads and higher broadcast reach.
        Document checks through a KYB provider aren&apos;t connected yet: review the profile, website and contact details manually.
      </p>
      <VerificationQueue items={r.data} />
    </>
  );
}
