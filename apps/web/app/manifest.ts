import type { MetadataRoute } from "next";

/** Installable app (Add to Home Screen): full-screen, opens on the feed. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VYBE — Watch. Join a challenge. Win.",
    short_name: "VYBE",
    description: "Short videos from real businesses, challenges with real prizes, and a reward for every eligible entry.",
    id: "/",
    start_url: "/feed?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#080915",
    theme_color: "#080915",
    categories: ["social", "entertainment", "shopping"],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Competitions", url: "/competitions", icons: [{ src: "/icons/192", sizes: "192x192" }] },
      { name: "Create", url: "/create", icons: [{ src: "/icons/192", sizes: "192x192" }] },
    ],
  };
}
