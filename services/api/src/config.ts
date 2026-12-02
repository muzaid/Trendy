import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default("127.0.0.1"),
  /** Comma-separated list of allowed web origins (for the CSRF Origin check). */
  WEB_ORIGIN: z.string().default("http://localhost:3000,http://127.0.0.1:3000"),
  SESSION_SECRET: z.string().optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .optional()
    // Unset stays undefined so the production default (Secure cookies) applies.
    .transform((v) => (v === undefined ? undefined : v === "true")),
  RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_GLOBAL_PER_MIN: z.coerce.number().int().min(1).default(600),
  MEDIA_DIR: z.string().default(".data/media"),
  FFMPEG_PATH: z.string().optional(),
  CARRIER_WEBHOOK_SECRET: z.string().optional(),
  /** Public URL of the web app, used in email links. Defaults to the first WEB_ORIGIN. */
  PUBLIC_WEB_URL: z.string().url().optional(),
  /** Require an authenticator (TOTP) for platform staff. Defaults to on in production, off in development and tests. */
  REQUIRE_STAFF_MFA: z.enum(["true", "false"]).optional(),
  /** Bearer token for GET /api/v1/metrics (required to expose metrics in production). */
  METRICS_TOKEN: z.string().min(16).optional(),
  /**
   * Content translation: none | mock (development only) | mymemory (free hosted service) | libretranslate (free,
   * self-hosted). Defaults: mock in development, none in production.
   */
  TRANSLATION_PROVIDER: z.enum(["none", "mock", "mymemory", "libretranslate"]).optional(),
  /** Contact address sent to MyMemory to raise its free daily limit (about 5,000 → 50,000 characters). Optional. */
  MYMEMORY_EMAIL: z.string().email().optional(),
  /** Base URL of your LibreTranslate server, e.g. http://localhost:5000. Required for libretranslate. */
  LIBRETRANSLATE_URL: z.string().url().optional(),
  /** API key, only if your LibreTranslate server asks for one. */
  LIBRETRANSLATE_API_KEY: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  /** Proxies allowed to set X-Forwarded-For: "loopback" (default: the web app proxy on the same host), a hop count, or comma-separated IPs/CIDRs. */
  TRUST_PROXY: z.string().optional(),
  DATABASE_URL: z.string().optional(),
});

export interface AppConfig {
  env: "development" | "test" | "production";
  port: number;
  host: string;
  webOrigins: string[];
  sessionSecret: string;
  sessionTtlDays: number;
  cookieSecure: boolean;
  rateLimitAuthPerMin: number;
  rateLimitGlobalPerMin: number;
  mediaDir: string;
  ffmpegPath?: string;
  carrierWebhookSecret: string;
  publicWebUrl: string;
  requireStaffMfa: boolean;
  metricsToken?: string;
  translationProvider: "none" | "mock" | "mymemory" | "libretranslate";
  translation: { mymemoryEmail?: string; libretranslateUrl?: string; libretranslateApiKey?: string };
  /** Web push (VAPID). Null when not configured: push is then unavailable and the app says so. */
  vapid: { publicKey: string; privateKey: string; subject: string } | null;
  trustProxy: string | number | boolean;
}

function parseTrustProxy(v: string | undefined): string | number | boolean {
  const s = v?.trim();
  if (!s) return "loopback";
  if (s === "false") return false;
  if (/^[0-9]+$/.test(s)) return Number(s);
  return s;
}

const DEV_ONLY_SECRET = "dev-only-insecure-session-secret-change-me-0000000000";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = envSchema.parse(env);
  let secret = e.SESSION_SECRET?.trim();
  if (!secret) {
    if (e.NODE_ENV === "production") throw new Error("SESSION_SECRET is required in production");
    secret = DEV_ONLY_SECRET;
  }
  if (e.NODE_ENV === "production" && secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  // The embedded PGlite database is for development and tests only.
  if (e.NODE_ENV === "production" && !e.DATABASE_URL?.trim()) throw new Error("DATABASE_URL is required in production");
  if (e.NODE_ENV === "production" && e.TRANSLATION_PROVIDER === "mock") throw new Error("The mock translation provider can't be used in production");
  if (e.TRANSLATION_PROVIDER === "libretranslate" && !e.LIBRETRANSLATE_URL) throw new Error("TRANSLATION_PROVIDER=libretranslate needs LIBRETRANSLATE_URL");
  return {
    env: e.NODE_ENV,
    port: e.API_PORT,
    host: e.API_HOST,
    webOrigins: e.WEB_ORIGIN.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean),
    sessionSecret: secret,
    sessionTtlDays: e.SESSION_TTL_DAYS,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === "production",
    rateLimitAuthPerMin: e.RATE_LIMIT_AUTH_PER_MIN,
    rateLimitGlobalPerMin: e.RATE_LIMIT_GLOBAL_PER_MIN,
    mediaDir: e.MEDIA_DIR,
    ffmpegPath: e.FFMPEG_PATH,
    metricsToken: e.METRICS_TOKEN,
    translationProvider: e.TRANSLATION_PROVIDER ?? (e.NODE_ENV === "production" ? "none" : "mock"),
    translation: { mymemoryEmail: e.MYMEMORY_EMAIL, libretranslateUrl: e.LIBRETRANSLATE_URL, libretranslateApiKey: e.LIBRETRANSLATE_API_KEY?.trim() || undefined },
    vapid: e.VAPID_PUBLIC_KEY?.trim() && e.VAPID_PRIVATE_KEY?.trim()
      ? { publicKey: e.VAPID_PUBLIC_KEY.trim(), privateKey: e.VAPID_PRIVATE_KEY.trim(), subject: e.VAPID_SUBJECT?.trim() || (e.PUBLIC_WEB_URL ?? e.WEB_ORIGIN.split(",")[0]!.trim()) }
      : null,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    requireStaffMfa: e.REQUIRE_STAFF_MFA ? e.REQUIRE_STAFF_MFA === "true" : e.NODE_ENV === "production",
    publicWebUrl: (e.PUBLIC_WEB_URL ?? e.WEB_ORIGIN.split(",")[0]!.trim()).replace(/\/$/, ""),
    carrierWebhookSecret: e.CARRIER_WEBHOOK_SECRET?.trim() || (e.NODE_ENV === "production" ? (() => { throw new Error("CARRIER_WEBHOOK_SECRET is required in production"); })() : "dev-only-carrier-webhook-secret"),
  };
}
