import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

/**
 * Development only: let a phone on the same network load the dev server's scripts (Next.js blocks
 * other hosts by default). This machine's private IPv4 addresses, so nothing is hard-coded.
 */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))
    .map((i) => i!.address);
}

const nextConfig: NextConfig = {
  transpilePackages: ["@vybe/domain"],
  allowedDevOrigins: process.env.NODE_ENV === "production" ? [] : lanAddresses(),
  poweredByHeader: false,
  experimental: {
    // Video uploads are streamed through the /api proxy in development (production uploads go direct to object storage).
    proxyClientMaxBodySize: "110mb",
    proxyTimeout: 300_000,
  },
  // The browser only talks to this origin; /api/* is proxied to the API service so session
  // cookies stay first-party (SameSite=Lax) and no CORS is needed.
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
  async headers() {
    const dev = process.env.NODE_ENV !== "production";
    // Next.js inlines its bootstrap scripts, so script-src needs 'unsafe-inline' (a nonce-based policy is a later hardening step).
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      // Business logos/covers may be hosted elsewhere (https only); uploads are same-origin.
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      `connect-src 'self'${dev ? " ws: wss:" : ""}`,
      "frame-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
