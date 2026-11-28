import { createDb, type DbHandle } from "@vybe/db";
import { DEMO_PASSWORD, seed } from "@vybe/db/seed";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp, type App } from "../src/app";
import { loadConfig, type AppConfig } from "../src/config";
import { NoopProcessor, type MediaProcessor } from "../src/media/processor";
import type { AppServices } from "../src/modules/types";
import { createServices } from "../src/services";

export interface TestCtx {
  app: App;
  handle: DbHandle;
  services: AppServices;
  config: AppConfig;
  mediaRoot: string;
  close(): Promise<void>;
}

/**
 * Fresh in-memory Postgres + temp media directory per test file.
 * `processor: "detect"` uses ffmpeg when installed; default is a no-op processor for speed/portability.
 */
export async function setup(opts: { processor?: "detect" | MediaProcessor; env?: Record<string, string> } = {}): Promise<TestCtx> {
  const handle = createDb({ pgliteDir: "memory://" });
  await handle.migrate();
  const root = mkdtempSync(join(tmpdir(), "vybe-test-"));
  await seed(handle.db, { mediaDir: "media", rootDir: root });
  const config = loadConfig({ NODE_ENV: "test", RATE_LIMIT_AUTH_PER_MIN: "1000", RATE_LIMIT_GLOBAL_PER_MIN: "100000", MEDIA_DIR: "media", ...opts.env });
  const services = await createServices(config, root, opts.processor === "detect" ? {} : { processor: opts.processor ?? new NoopProcessor() });
  const app = await buildApp({ db: handle.db, config, services });
  await app.ready();
  return {
    app, handle, services, config, mediaRoot: join(root, "media"),
    close: async () => { await app.close(); await handle.close(); rmSync(root, { recursive: true, force: true }); },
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
