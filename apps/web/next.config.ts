import type { NextConfig } from "next";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  transpilePackages: ["@vybe/domain"],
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
    return [
      {
        source: "/:path*",
        headers: [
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
