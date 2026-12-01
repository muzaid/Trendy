/**
 * Load test against a running VYBE server (staging or a local server), over real HTTP.
 *
 *   LOAD_BASE_URL=https://staging.example.com LOAD_VUS=50 LOAD_SECONDS=120 pnpm --filter @vybe/api load
 *
 * Each virtual user signs in once (demo account), then loops over a weighted mix of the busiest reads and a few
 * writes (views, likes) with a short think time. Reports throughput, latency percentiles, errors and 429s per endpoint.
 *
 * - Only run it against staging or a local server with the demo seed: it signs in with demo accounts.
 * - Rate limits are per client IP. A single load machine hits them quickly; that is the limiter working. To measure
 *   capacity behind the limiter, run the generator where the API trusts its X-Forwarded-For (LOAD_SPREAD_IPS=1 sends
 *   a different documentation-range IP per virtual user; this only has an effect from a trusted proxy address).
 * - Exit code 1 if the error rate (5xx or network) exceeds LOAD_MAX_ERROR_RATE (default 1%) or p95 exceeds LOAD_MAX_P95_MS.
 */
const BASE = (process.env.LOAD_BASE_URL ?? "http://127.0.0.1:4000").replace(/\/$/, "");
const VUS = Number(process.env.LOAD_VUS ?? 20);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 30);
const THINK_MS = Number(process.env.LOAD_THINK_MS ?? 200);
const SPREAD = process.env.LOAD_SPREAD_IPS === "1";
const MAX_ERROR_RATE = Number(process.env.LOAD_MAX_ERROR_RATE ?? 0.01);
const MAX_P95 = Number(process.env.LOAD_MAX_P95_MS ?? 0);
const PASSWORD = process.env.LOAD_PASSWORD ?? "VybeDemo2026!";
const ACCOUNTS = (process.env.LOAD_ACCOUNTS ?? "ben@example.com,maya@example.com,sofia@example.com,chloe@example.com,felix@example.com,ayesha@example.com,arjun@example.com").split(",");

interface Stat { n: number; times: number[]; errors: number; limited: number; other4xx: number }
const stats = new Map<string, Stat>();
const stat = (k: string) => stats.get(k) ?? (stats.set(k, { n: 0, times: [], errors: 0, limited: 0, other4xx: 0 }), stats.get(k)!);

async function call(name: string, path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) {
  const s = stat(name);
  const headers: Record<string, string> = { accept: "application/json" };
  if (init.cookie) headers.cookie = init.cookie;
  if (init.ip) headers["x-forwarded-for"] = init.ip;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const t = performance.now();
  try {
    const res = await fetch(`${BASE}/api/v1${path}`, { method: init.method ?? "GET", headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined });
    const text = await res.text();
    s.n++;
    s.times.push(performance.now() - t);
    if (res.status === 429) s.limited++;
    else if (res.status >= 500) s.errors++;
    else if (res.status >= 400) s.other4xx++;
    return { status: res.status, text, headers: res.headers };
  } catch {
    s.n++;
    s.errors++;
    return null;
  }
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]! : 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function vu(i: number, until: number, ids: { videos: string[] }) {
  const ip = SPREAD ? `198.51.100.${(i % 250) + 1}` : undefined;
  const login = await call("auth · login", "/auth/login", { method: "POST", body: { email: ACCOUNTS[i % ACCOUNTS.length], password: PASSWORD }, ip });
  const cookie = login?.headers.get("set-cookie")?.split(";")[0];
  // Weighted mix: what people do most.
  const mix: [number, () => Promise<unknown>][] = [
    [30, () => call("feed · for you", "/feed?tab=for_you&limit=8", { cookie, ip })],
    [15, () => call("feed · trending", "/feed?tab=trending&limit=8", { ip })],
    [8, () => call("search", "/search?q=trail", { cookie, ip })],
    [8, () => call("business profile", "/businesses/northwind-outdoor", { cookie, ip })],
    [6, () => call("business passport", "/businesses/saffron-and-salt/passport", { cookie, ip })],
    [5, () => call("competitions", "/competitions?status=active", { cookie, ip })],
    [4, () => call("live listing", "/live", { cookie, ip })],
    [4, () => call("notifications", "/me/notifications", { cookie, ip })],
    [3, () => call("trends", "/trends?window=7d", { ip })],
    [3, () => call("communities", "/communities", { cookie, ip })],
    [10, () => { const v = ids.videos[Math.floor(Math.random() * ids.videos.length)]; return call("video view (write)", `/videos/${v}/views`, { method: "POST", body: { watchMs: 4000, completed: false }, cookie, ip }); }],
    [4, () => { const v = ids.videos[Math.floor(Math.random() * ids.videos.length)]; return call("like (write)", `/videos/${v}/like`, { method: "PUT", cookie, ip }); }],
  ];
  const total = mix.reduce((a, [w]) => a + w, 0);
  while (Date.now() < until) {
    let r = Math.random() * total;
    for (const [w, run] of mix) { if ((r -= w) <= 0) { await run(); break; } }
    await sleep(THINK_MS * (0.5 + Math.random()));
  }
}

async function main() {
  const feed = await call("setup", "/feed?tab=trending&limit=20", { ip: SPREAD ? "198.51.100.254" : undefined });
  if (!feed || feed.status !== 200) throw new Error(`Can't reach ${BASE} (feed returned ${feed?.status ?? "no response"})`);
  const videos = (JSON.parse(feed.text).data as { video?: { id: string }; id?: string }[]).map((x) => x.video?.id ?? x.id).filter(Boolean) as string[];
  stats.delete("setup");
  console.log(`Load test: ${BASE} · ${VUS} virtual users · ${SECONDS}s · think ${THINK_MS} ms${SPREAD ? " · spread IPs" : ""}`);
  const start = Date.now();
  const until = start + SECONDS * 1000;
  await Promise.all(Array.from({ length: VUS }, (_, i) => sleep(i * 50).then(() => vu(i, until, { videos }))));
  const elapsed = (Date.now() - start) / 1000;

  let n = 0, errors = 0, limited = 0;
  const all: number[] = [];
  console.log("\n| Endpoint | requests | p50 ms | p95 ms | p99 ms | 5xx/net | 429 | other 4xx |\n|---|---|---|---|---|---|---|---|");
  for (const [name, s] of [...stats].sort((a, b) => b[1].n - a[1].n)) {
    const t = s.times.sort((a, b) => a - b);
    all.push(...t);
    n += s.n; errors += s.errors; limited += s.limited;
    console.log(`| ${name} | ${s.n} | ${pct(t, 0.5).toFixed(1)} | ${pct(t, 0.95).toFixed(1)} | ${pct(t, 0.99).toFixed(1)} | ${s.errors} | ${s.limited} | ${s.other4xx} |`);
  }
  all.sort((a, b) => a - b);
  const p95 = pct(all, 0.95);
  console.log(`\nTotal ${n} requests in ${elapsed.toFixed(1)} s = ${(n / elapsed).toFixed(1)} req/s · p50 ${pct(all, 0.5).toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · p99 ${pct(all, 0.99).toFixed(1)} ms`);
  console.log(`Errors (5xx or network): ${errors} (${((errors / Math.max(1, n)) * 100).toFixed(2)}%) · rate-limited (429): ${limited}`);
  const failed = errors / Math.max(1, n) > MAX_ERROR_RATE || (MAX_P95 > 0 && p95 > MAX_P95);
  if (failed) { console.error("FAILED thresholds"); process.exit(1); }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
