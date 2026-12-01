import "server-only";
import { ImageResponse } from "next/og";

/**
 * Link-preview cards (Open Graph images) for WhatsApp, X, Instagram DMs, iMessage and the like.
 * Rendered on demand from public data only: no session cookie is sent, so a preview never shows something
 * the person who opens the link couldn't see.
 */
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

/** Anonymous API read; null when it isn't public (or the API is down), so the card falls back to a generic one. */
export async function publicApi<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1${path}`, { cache: "no-store" });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** An API media URL as a data URL the renderer can embed (JPEG/PNG only). */
async function inlineImage(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url.startsWith("http") ? url : `${API_ORIGIN}${url}`, { cache: "no-store" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png)/.test(type)) return null;
    return `data:${type.split(";")[0]};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export interface CardInput {
  eyebrow: string;
  title: string;
  subtitle?: string | null;
  /** Short highlighted pills, e.g. "Win AED 2,000" or "Vote now". */
  badges?: string[];
  /** A portrait poster (shown as a phone-shaped tile) or a wide cover (shown as the background). */
  image?: { url: string | null | undefined; shape: "portrait" | "wide" };
}

export async function renderCard({ eyebrow, title, subtitle, badges = [], image }: CardInput) {
  const src = await inlineImage(image?.url);
  const portrait = src && image?.shape === "portrait";
  const wide = src && image?.shape === "wide";
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#080915", color: "white", fontFamily: "sans-serif", position: "relative" }}>
        {wide && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" width={1200} height={630} style={{ position: "absolute", top: 0, left: 0, objectFit: "cover", opacity: 0.35 }} />
        )}
        <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", backgroundImage: "radial-gradient(70% 90% at 0% 0%, rgba(200,255,60,0.22), transparent 60%), linear-gradient(90deg, rgba(8,9,21,0.95) 40%, rgba(8,9,21,0.55))" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", flex: 1, padding: "56px 64px", position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <svg width="56" height="56" viewBox="0 0 40 40">
              <rect width="40" height="40" rx="11" fill="#C8FF3C" />
              <path d="M10 12.5 17.6 28a1.6 1.6 0 0 0 2.9 0L22 25" stroke="#080915" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <path d="M24.5 19.5 30 11.5" stroke="#080915" strokeWidth="4" strokeLinecap="round" fill="none" />
              <circle cx="30.5" cy="27.5" r="2.6" fill="#080915" />
            </svg>
            <span style={{ fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }}>VYBE</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: portrait ? 700 : 1000 }}>
            <span style={{ fontSize: 28, color: "#C8FF3C", fontWeight: 700 }}>{clip(eyebrow, 60)}</span>
            <span style={{ fontSize: title.length > 60 ? 50 : 62, fontWeight: 800, lineHeight: 1.08, letterSpacing: -1 }}>{clip(title, 90)}</span>
            {subtitle && <span style={{ fontSize: 28, color: "#c9ccdf", lineHeight: 1.3 }}>{clip(subtitle, 120)}</span>}
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            {badges.slice(0, 3).map((b, i) => (
              <span key={b} style={{ display: "flex", padding: "12px 24px", borderRadius: 999, fontSize: 26, fontWeight: 700, background: i === 0 ? "#C8FF3C" : "rgba(255,255,255,0.12)", color: i === 0 ? "#080915" : "white" }}>{clip(b, 40)}</span>
            ))}
          </div>
        </div>
        {portrait && (
          <div style={{ display: "flex", alignItems: "center", paddingRight: 64, position: "relative" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" width={300} height={533} style={{ borderRadius: 32, objectFit: "cover", border: "4px solid rgba(255,255,255,0.15)" }} />
          </div>
        )}
      </div>
    ),
    OG_SIZE,
  );
}
