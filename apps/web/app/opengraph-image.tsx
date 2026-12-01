import { OG_CONTENT_TYPE, OG_SIZE, renderCard } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "VYBE: watch short videos, join a challenge, win real prizes";

/** Default link preview for pages without their own card. */
export default function Image() {
  return renderCard({
    eyebrow: "Short videos from real businesses",
    title: "Watch. Join a challenge. Win real prizes.",
    subtitle: "Every eligible entry gets a reward. Prizes are listed up front.",
    badges: ["Join free", "Real prizes"],
  });
}
