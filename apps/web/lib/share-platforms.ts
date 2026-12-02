import type { ShareChannel } from "@vybe/domain";

/**
 * Where people can share to, and how. "link" platforms take a prepared URL; "app" platforms (Instagram, TikTok,
 * Snapchat) have no web share link, so we copy the caption and open the app for the person to paste.
 */
export interface SharePayload {
  /** Absolute page URL (without tracking parameters). */
  url: string;
  title: string;
  /** The message: what the person would type. */
  text: string;
  hashtags: string[];
}

export interface Platform {
  id: ShareChannel;
  name: string;
  /** Tile colour (brand-ish) and icon colour. */
  bg: string;
  fg: string;
  kind: "link" | "app" | "copy" | "native" | "qr";
  /** For "link": the share URL. For "app": the app/website to open after copying the caption. */
  href?: (p: SharePayload) => string;
  /** Platforms that ignore prefilled text get the caption copied so it can be pasted. */
  copiesCaption?: boolean;
}

/** The page link with where it was shared, so businesses can see which platforms bring visitors. */
export function trackedUrl(url: string, channel: ShareChannel) {
  const u = new URL(url);
  u.searchParams.set("utm_source", channel);
  u.searchParams.set("utm_medium", "share");
  u.searchParams.set("utm_campaign", "vybe");
  return u.toString();
}

const enc = encodeURIComponent;
const tags = (h: string[], n = 3) => h.slice(0, n).map((t) => `#${t.replace(/^#/, "")}`).join(" ");

/** The message as it reads best on each platform. */
export function captionFor(channel: ShareChannel, p: SharePayload): string {
  const url = trackedUrl(p.url, channel);
  switch (channel) {
    case "x": {
      // 280 characters, links count as 23.
      const tail = ` ${tags(p.hashtags, 2)}`.trimEnd();
      const room = 280 - 24 - tail.length;
      const body = p.text.length > room ? `${p.text.slice(0, room - 1).trimEnd()}…` : p.text;
      return `${body}${tail}`;
    }
    case "instagram":
    case "tiktok":
    case "snapchat":
      // Links in captions aren't clickable there: put it in the bio or a link sticker.
      return `${p.text}\n\n${tags(p.hashtags, 5)}\n\n🔗 ${url}`.replace(/\n\n\n+/g, "\n\n").trim();
    case "linkedin":
      return `${p.text}\n\n${url}`;
    case "email":
      return `${p.text}\n\n${url}`;
    default:
      return `${p.text}\n${url}`;
  }
}

export const PLATFORMS: Platform[] = [
  { id: "whatsapp", name: "WhatsApp", bg: "#25D366", fg: "#ffffff", kind: "link", href: (p) => `https://wa.me/?text=${enc(captionFor("whatsapp", p))}` },
  { id: "instagram", name: "Instagram", bg: "linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)", fg: "#ffffff", kind: "app", href: () => "https://www.instagram.com/" },
  { id: "tiktok", name: "TikTok", bg: "#000000", fg: "#ffffff", kind: "app", href: () => "https://www.tiktok.com/upload" },
  { id: "snapchat", name: "Snapchat", bg: "#FFFC00", fg: "#000000", kind: "app", href: () => "https://www.snapchat.com/" },
  { id: "x", name: "X", bg: "#000000", fg: "#ffffff", kind: "link", href: (p) => `https://x.com/intent/post?text=${enc(captionFor("x", p))}&url=${enc(trackedUrl(p.url, "x"))}` },
  { id: "facebook", name: "Facebook", bg: "#1877F2", fg: "#ffffff", kind: "link", copiesCaption: true, href: (p) => `https://www.facebook.com/sharer/sharer.php?u=${enc(trackedUrl(p.url, "facebook"))}` },
  { id: "telegram", name: "Telegram", bg: "#229ED9", fg: "#ffffff", kind: "link", href: (p) => `https://t.me/share/url?url=${enc(trackedUrl(p.url, "telegram"))}&text=${enc(p.text)}` },
  { id: "linkedin", name: "LinkedIn", bg: "#0A66C2", fg: "#ffffff", kind: "link", copiesCaption: true, href: (p) => `https://www.linkedin.com/sharing/share-offsite/?url=${enc(trackedUrl(p.url, "linkedin"))}` },
  { id: "messenger", name: "Messenger", bg: "linear-gradient(45deg,#0099ff,#a033ff,#ff5280)", fg: "#ffffff", kind: "link", href: (p) => `fb-messenger://share?link=${enc(trackedUrl(p.url, "messenger"))}` },
  { id: "sms", name: "Messages", bg: "#34C759", fg: "#ffffff", kind: "link", href: (p) => `sms:?&body=${enc(captionFor("sms", p))}` },
  { id: "email", name: "Email", bg: "#5b6178", fg: "#ffffff", kind: "link", href: (p) => `mailto:?subject=${enc(p.title)}&body=${enc(captionFor("email", p))}` },
  { id: "copy", name: "Copy link", bg: "#2a2f4a", fg: "#ffffff", kind: "copy" },
  { id: "qr", name: "QR code", bg: "#2a2f4a", fg: "#ffffff", kind: "qr" },
  { id: "native", name: "More", bg: "#2a2f4a", fg: "#ffffff", kind: "native" },
];

/** Platforms that make sense in "share to several" (one tap each; browsers allow one new window per tap). */
export const MULTI_PLATFORMS = PLATFORMS.filter((p) => p.kind === "link" || p.kind === "app").filter((p) => p.id !== "messenger");

export function hashtagsOf(text: string) {
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]!);
}
