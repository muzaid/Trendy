import { staffApi } from "@/lib/server";
import { PolicyMatrix, type PolicyData } from "./matrix";

export const metadata = { title: "Country policy" };

export default async function PoliciesPage() {
  const r = await staffApi<PolicyData>("/admin/policies");
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Country policy engine</h1>
      <p className="mt-2 max-w-3xl text-ink-500">
        What&apos;s available where, and from what age. Changes take effect immediately, are versioned (never overwritten) and need a reason.
        Values are placeholders until confirmed by legal review in each market. {r.canEdit ? "" : "Only platform admins can change policy."}
      </p>
      <PolicyMatrix data={r} />
    </>
  );
}
