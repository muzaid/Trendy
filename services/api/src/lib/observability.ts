import { jobs, type Db } from "@vybe/db";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";
import type { AppConfig } from "../config";
import { lastTickAt } from "./scheduler";

/**
 * Minimal, dependency-free metrics in Prometheus text format. Route labels use the route *pattern*
 * (e.g. /api/v1/videos/:id), never raw URLs, so cardinality stays bounded and no ids or PII leak into metrics.
 */
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

interface Series { count: number; sum: number; buckets: number[] }
const requests = new Map<string, number>();
const durations = new Map<string, Series>();
const started = Date.now();

function key(labels: Record<string, string>) {
  return Object.entries(labels).map(([k, v]) => `${k}="${v.replace(/["\\\n]/g, "_")}"`).join(",");
}

export function recordRequest(method: string, route: string, status: number, seconds: number) {
  const statusClass = `${Math.floor(status / 100)}xx`;
  const k = key({ method, route, status: statusClass });
  requests.set(k, (requests.get(k) ?? 0) + 1);
  const dk = key({ method, route });
  const s = durations.get(dk) ?? { count: 0, sum: 0, buckets: BUCKETS.map(() => 0) };
  s.count++; s.sum += seconds;
  BUCKETS.forEach((b, i) => { if (seconds <= b) s.buckets[i]!++; });
  durations.set(dk, s);
}

export async function renderMetrics(db: Db) {
  const lines: string[] = [];
  lines.push("# HELP vybe_http_requests_total HTTP requests by route pattern and status class.", "# TYPE vybe_http_requests_total counter");
  for (const [k, v] of requests) lines.push(`vybe_http_requests_total{${k}} ${v}`);
  lines.push("# HELP vybe_http_request_duration_seconds Request latency.", "# TYPE vybe_http_request_duration_seconds histogram");
  for (const [k, s] of durations) {
    BUCKETS.forEach((b, i) => lines.push(`vybe_http_request_duration_seconds_bucket{${k},le="${b}"} ${s.buckets[i]}`));
    lines.push(`vybe_http_request_duration_seconds_bucket{${k},le="+Inf"} ${s.count}`, `vybe_http_request_duration_seconds_sum{${k}} ${s.sum.toFixed(6)}`, `vybe_http_request_duration_seconds_count{${k}} ${s.count}`);
  }
  const q = await jobQueueStats(db);
  lines.push("# HELP vybe_jobs Background jobs by status.", "# TYPE vybe_jobs gauge");
  for (const [status, n] of Object.entries(q.byStatus)) lines.push(`vybe_jobs{status="${status}"} ${n}`);
  lines.push("# HELP vybe_jobs_oldest_queued_seconds Age of the oldest due job (queue lag).", "# TYPE vybe_jobs_oldest_queued_seconds gauge", `vybe_jobs_oldest_queued_seconds ${q.oldestDueSeconds}`);
  const mem = process.memoryUsage();
  const last = await lastTickAt(db);
  lines.push("# HELP vybe_scheduler_last_tick_seconds Seconds since the minute ticks last ran on any instance (-1 = never).", "# TYPE vybe_scheduler_last_tick_seconds gauge", `vybe_scheduler_last_tick_seconds ${last ? Math.round((Date.now() - last.getTime()) / 1000) : -1}`);
  lines.push("# TYPE vybe_process_resident_memory_bytes gauge", `vybe_process_resident_memory_bytes ${mem.rss}`);
  lines.push("# TYPE vybe_process_uptime_seconds gauge", `vybe_process_uptime_seconds ${Math.round((Date.now() - started) / 1000)}`);
  return `${lines.join("\n")}\n`;
}

export async function jobQueueStats(db: Db) {
  const rows = await db.select({ status: jobs.status, n: sql<number>`count(*)::int` }).from(jobs).groupBy(jobs.status);
  const [oldest] = await db.select({ at: sql<string | null>`min(${jobs.runAt})` }).from(jobs).where(sql`${jobs.status} = 'queued' and ${jobs.runAt} <= now()`);
  const byStatus: Record<string, number> = { queued: 0, running: 0, done: 0, dead: 0 };
  for (const r of rows) byStatus[r.status] = r.n;
  const oldestDueSeconds = oldest?.at ? Math.max(0, Math.round((Date.now() - new Date(oldest.at).getTime()) / 1000)) : 0;
  return { byStatus, oldestDueSeconds };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Accept a well-formed upstream request id (from the load balancer / web proxy) so logs correlate across hops. */
export const requestIdFrom = (header: unknown, fallback: () => string) => (typeof header === "string" && UUID.test(header) ? header : fallback());

export function registerObservability(app: FastifyInstance, db: Db, config: AppConfig) {
  app.addHook("onRequest", async (req, reply) => {
    reply.header("x-request-id", req.id);
    (req as unknown as { startedAt: bigint }).startedAt = process.hrtime.bigint();
  });
  app.addHook("onResponse", async (req, reply) => {
    const start = (req as unknown as { startedAt?: bigint }).startedAt;
    if (!start) return;
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    recordRequest(req.method, req.routeOptions?.url ?? "unmatched", reply.statusCode, seconds);
  });

  /** Readiness: the database answers and the job queue isn't wedged. Liveness stays at /api/v1/health. */
  app.get("/api/v1/health/ready", { schema: { tags: ["system"] } }, async (_req, reply) => {
    const checks: Record<string, unknown> = {};
    let ok = true;
    try {
      await db.execute(sql`select 1`);
      checks.database = "ok";
      const q = await jobQueueStats(db);
      checks.jobs = { ...q.byStatus, oldestDueSeconds: q.oldestDueSeconds };
      if (q.oldestDueSeconds > 15 * 60) { ok = false; checks.jobsLagging = true; }
      // Reported, not failed on: a stopped worker must not take the API out of the load balancer. Alert on the metric.
      const last = await lastTickAt(db);
      checks.scheduler = { lastTickSeconds: last ? Math.round((Date.now() - last.getTime()) / 1000) : null };
    } catch {
      ok = false;
      checks.database = "unavailable";
    }
    return reply.status(ok ? 200 : 503).send({ status: ok ? "ok" : "degraded", checks, time: new Date().toISOString() });
  });

  /** Prometheus scrape endpoint. Requires METRICS_TOKEN in production (bearer); open locally for development. */
  app.get("/api/v1/metrics", { schema: { hide: true } }, async (req, reply) => {
    if (config.metricsToken) {
      const got = String(req.headers.authorization ?? "").replace(/^Bearer /i, "");
      const a = Buffer.from(got), b = Buffer.from(config.metricsToken);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return reply.status(401).send({ error: { code: "unauthenticated", message: "Metrics token required", requestId: req.id } });
    } else if (config.env === "production") {
      return reply.status(404).send({ error: { code: "not_found", message: "Not found", requestId: req.id } });
    }
    return reply.header("content-type", "text/plain; version=0.0.4").header("cache-control", "no-store").send(await renderMetrics(db));
  });
}
