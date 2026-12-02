import { createDb, type DbHandle } from "@vybe/db";
import { DEMO_PASSWORD, seed } from "@vybe/db/seed";
import { sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp, type App } from "../src/app";
import { loadConfig, type AppConfig } from "../src/config";
import { NoopProcessor, type MediaProcessor } from "../src/media/processor";
import type { AppServices } from "../src/modules/types";
import type { PushProvider } from "../src/push/provider";
import { createServices } from "../src/services";
import type { TranslationProvider } from "../src/translation/provider";

export interface TestCtx {
  app: App;
  handle: DbHandle;
  services: AppServices;
  config: AppConfig;
  mediaRoot: string;
  close(): Promise<void>;
}

/**
 * A fresh database per test file: in-memory PGlite by default, or — when TEST_DATABASE_URL points at a Postgres
 * server (CI) — a throwaway database created on that server and dropped afterwards, so locking/concurrency code
 * is exercised on real Postgres too.
 */
async function freshDatabase(): Promise<{ handle: DbHandle; drop(): Promise<void> }> {
  const serverUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!serverUrl) return { handle: createDb({ pgliteDir: "memory://" }), drop: async () => {} };
  const name = `vybe_test_${randomBytes(6).toString("hex")}`;
  const admin = createDb({ databaseUrl: serverUrl });
  await admin.db.execute(sql.raw(`create database ${name}`));
  await admin.close();
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return {
    handle: createDb({ databaseUrl: url.toString() }),
    drop: async () => {
      const a = createDb({ databaseUrl: serverUrl });
      await a.db.execute(sql.raw(`drop database if exists ${name} with (force)`));
      await a.close();
    },
  };
}

/** Fresh database + temp media directory per test file. `processor: "detect"` uses ffmpeg when installed. */
export async function setup(opts: { processor?: "detect" | MediaProcessor; env?: Record<string, string>; auditSkipValidation?: boolean; push?: PushProvider; translation?: TranslationProvider } = {}): Promise<TestCtx> {
  const { handle, drop } = await freshDatabase();
  await handle.migrate();
  const root = mkdtempSync(join(tmpdir(), "vybe-test-"));
  await seed(handle.db, { mediaDir: "media", rootDir: root });
  const config = loadConfig({ NODE_ENV: "test", RATE_LIMIT_AUTH_PER_MIN: "1000", RATE_LIMIT_GLOBAL_PER_MIN: "100000", MEDIA_DIR: "media", ...opts.env });
  const services = await createServices(config, root, { ...(opts.processor === "detect" ? {} : { processor: opts.processor ?? new NoopProcessor() }), ...(opts.push && { push: opts.push }), ...(opts.translation && { translation: opts.translation }) });
  const app = await buildApp({ db: handle.db, config, services }, { auditSkipValidation: opts.auditSkipValidation });
  await app.ready();
  return {
    app, handle, services, config, mediaRoot: join(root, "media"),
    close: async () => { await app.close(); await handle.close(); await drop(); rmSync(root, { recursive: true, force: true }); },
  };
}

export function cookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : [raw];
  const c = list.find((v): v is string => typeof v === "string" && v.startsWith("vybe_session="));
  if (!c) throw new Error("no session cookie");
  return c.split(";")[0]!;
}

export async function login(app: App, email: string, password = DEMO_PASSWORD) {
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed for ${email}: ${res.body}`);
  return { cookie: cookieFrom(res), me: res.json().user };
}

export const EMAILS = {
  layla: "layla@saffronandsalt.example", // owner, Saffron & Salt
  omar: "omar@saffronandsalt.example", // content_editor, Saffron & Salt
  jake: "jake@northwindoutdoor.example", // owner, Northwind
  sofia: "sofia@example.com", // consumer (BR)
  maya: "maya@example.com", // consumer (US)
  arjun: "arjun@example.com", // analyst at Pixel Forge
  tom: "tom@example.com", // 15-year-old consumer
  ben: "ben@example.com", // consumer (US)
};
