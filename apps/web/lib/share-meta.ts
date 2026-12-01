import type { Metadata } from "next";

/** Title/description for a shareable page, mirrored into Open Graph and X cards (the image comes from the route's opengraph-image). */
export function shareMeta(title: string, description: string, type: "website" | "video.other" | "profile" = "website"): Metadata {
  return {
    title,
    description,
    openGraph: { title, description, type, siteName: "VYBE" },
    twitter: { card: "summary_large_image", title, description },
  };
}
