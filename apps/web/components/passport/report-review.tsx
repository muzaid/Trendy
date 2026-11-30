"use client";

import { useState } from "react";
import { ReportDialog } from "@/components/video/report-dialog";

export function ReportReviewButton({ reviewId }: { reviewId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 text-xs text-ink-400 underline hover:text-white">Report review</button>
      <ReportDialog open={open} onClose={() => setOpen(false)} targetType="review" targetId={reviewId} />
    </>
  );
}
