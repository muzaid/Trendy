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
    .transform((v) => v === "true"),
  RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_GLOBAL_PER_MIN: z.coerce.number().int().min(1).default(600),
  MEDIA_DIR: z.string().default(".data/media"),
  FFMPEG_PATH: z.string().optional(),
  CARRIER_WEBHOOK_SECRET: z.string().optional(),
  /** Public URL of the web app, used in email links. Defaults to the first WEB_ORIGIN. */
  PUBLIC_WEB_URL: z.string().url().optional(),
  /** Require an authenticator (TOTP) for platform staff. Defaults to on in production, off in development and tests. */
  REQUIRE_STAFF_MFA: z.enum(["true", "false"]).optional(),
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
    requireStaffMfa: e.REQUIRE_STAFF_MFA ? e.REQUIRE_STAFF_MFA === "true" : e.NODE_ENV === "production",
    publicWebUrl: (e.PUBLIC_WEB_URL ?? e.WEB_ORIGIN.split(",")[0]!.trim()).replace(/\/$/, ""),
    carrierWebhookSecret: e.CARRIER_WEBHOOK_SECRET?.trim() || (e.NODE_ENV === "production" ? (() => { throw new Error("CARRIER_WEBHOOK_SECRET is required in production"); })() : "dev-only-carrier-webhook-secret"),
  };
}
