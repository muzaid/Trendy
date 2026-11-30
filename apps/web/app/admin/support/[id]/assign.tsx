"use client";

import { UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";

export function AssignButton({ caseId }: { caseId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function assign() {
    setBusy(true);
    try {
      await api(`/admin/support/${caseId}/assign`, { method: "POST", body: { toMe: true } });
      toast("success", "Assigned to you");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof ApiError ? e.message : "Couldn't assign");
    } finally {
      setBusy(false);
    }
  }
  return <Button variant="outline-light" size="sm" icon={<UserCheck className="size-4" aria-hidden />} loading={busy} onClick={assign}>Assign to me</Button>;
}
