/**
 * Latency check for hot endpoints against the seeded demo database (in-memory PGlite, in-process).
 * Run: pnpm --filter @vybe/api perf
 * Numbers are relative (single process, no network); use them to catch regressions, not as capacity figures.
 */
import { createDb } from "@vybe/db";
import { DEMO_PASSWORD, seed } from "@vybe/db/seed";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { NoopProcessor } from "../src/media/processor";
import { createServices } from "../src/services";

const RUNS = Number(process.env.PERF_RUNS ?? 40);

async function main() {
  const handle = createDb({ pgliteDir: "memory://" });
  await handle.migrate();
  const root = mkdtempSync(join(tmpdir(), "vybe-perf-"));
  await seed(handle.db, { mediaDir: "media", rootDir: root });
  const config = loadConfig({ NODE_ENV: "test", RATE_LIMIT_AUTH_PER_MIN: "1000", RATE_LIMIT_GLOBAL_PER_MIN: "1000000", MEDIA_DIR: "media" });
  const app = await buildApp({ db: handle.db, config, services: await createServices(config, root, { processor: new NoopProcessor() }) });
  await app.ready();
  const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "ben@example.com", password: DEMO_PASSWORD } });
  const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
  const biz: string = (await app.inject({ method: "GET", url: "/api/v1/businesses/northwind-outdoor" })).json().business.id;

  const targets: [string, string, boolean][] = [
    ["Feed · For You (signed in, ads)", "/api/v1/feed?tab=for_you&limit=8", true],
    ["Feed · Trending (anonymous)", "/api/v1/feed?tab=trending&limit=8", false],
    ["Search", "/api/v1/search?q=trail", false],
    ["Business profile", "/api/v1/businesses/northwind-outdoor", false],
    ["Competitions list", "/api/v1/competitions?status=active", false],
    ["Winners Center", "/api/v1/winners", false],
    ["Stories rail", "/api/v1/stories", true],
    ["Live listing", "/api/v1/live", false],
    ["Notifications", "/api/v1/me/notifications", true],
    ["Rewards wallet", "/api/v1/me/rewards", true],
    ["Studio analytics (owner)", `/api/v1/businesses/${biz}/analytics?range=30d`, false],
    // Expansion X1–X5 (added in X6).
    ["Business Passport", "/api/v1/businesses/northwind-outdoor/passport", false],
    ["Trend Radar (cached 60 s after the first request)", "/api/v1/trends?window=7d", false],
    ["Local discovery", "/api/v1/local?city=ae-dubai", false],
    ["Creators", "/api/v1/creators", false],
    ["Communities", "/api/v1/communities", true],
    ["Challenge Chains", "/api/v1/chains", false],
    ["Champions", "/api/v1/champions", false],
    ["Support cases (mine)", "/api/v1/support/cases", true],
    ["Studio · Growth Score (owner)", `/api/v1/businesses/${biz}/growth-score`, false],
    ["Studio · Customers (owner)", `/api/v1/businesses/${biz}/customers`, false],
    ["Studio · Campaign builder (owner)", `/api/v1/businesses/${biz}/campaign-builder`, false],
    ["Studio · Conversions (owner)", `/api/v1/businesses/${biz}/conversions?days=30`, false],
  ];
  const owner = String((await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "jake@northwindoutdoor.example", password: DEMO_PASSWORD } })).headers["set-cookie"]).split(";")[0]!;

  const rows: { name: string; p50: number; p95: number; status: number }[] = [];
  for (const [name, url, auth] of targets) {
    const c = name.startsWith("Studio") ? owner : auth ? cookie : undefined;
    const times: number[] = [];
    let status = 0;
    for (let i = 0; i < RUNS; i++) {
      const t = process.hrtime.bigint();
      const r = await app.inject({ method: "GET", url, headers: c ? { cookie: c } : {} });
      times.push(Number(process.hrtime.bigint() - t) / 1e6);
      status = r.statusCode;
    }
    times.sort((a, b) => a - b);
    rows.push({ name, p50: times[Math.floor(times.length * 0.5)]!, p95: times[Math.floor(times.length * 0.95)]!, status });
  }
  console.log(`\n${RUNS} runs each (in-process, seeded in-memory Postgres)\n`);
  console.log("| Endpoint | status | p50 ms | p95 ms |\n|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.name} | ${r.status} | ${r.p50.toFixed(1)} | ${r.p95.toFixed(1)} |`);
  await app.close();
  await handle.close();
  rmSync(root, { recursive: true, force: true });
}

main().catch((e) => { console.error(e); process.exit(1); });
