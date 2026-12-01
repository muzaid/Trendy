import { createDbFromEnv, REPO_ROOT } from "@vybe/db";
import { dataKey } from "@vybe/db/crypto";
import { seed } from "@vybe/db/seed";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createServices } from "./services";
import { tickCompetitions } from "./modules/competitions/service";
import { tickFulfillment } from "./modules/fulfillment/service";
import { tickVerification } from "./modules/verification";
import { tickBookings } from "./modules/bookings";
import { tickCrm } from "./modules/crm";
import { tickLoyalty } from "./modules/loyalty";
import { tickGrowth } from "./modules/passport";
import { tickAffiliates } from "./modules/affiliates";
import { startWorker } from "./lib/jobs";
import { acquireTickLease, processRole, pruneJobs } from "./lib/scheduler";
import { createServer } from "node:http";
import { buildJobHandlers } from "./modules/messaging/jobs";

const config = loadConfig();
// all (default): HTTP + ticks + job worker in one process. api: HTTP only. worker: ticks + job worker, with a bare health endpoint.
const role = processRole();
dataKey(); // fail fast: production refuses to start without FULFILLMENT_DATA_KEY
const handle = createDbFromEnv(REPO_ROOT);
const services = await createServices(config, REPO_ROOT);

await handle.migrate();
if (handle.driver === "pglite" && config.env !== "production") {
  // Local convenience: an empty embedded database is seeded automatically.
  await seed(handle.db, { log: (m) => console.log(`[seed] ${m}`), mediaDir: config.mediaDir, rootDir: REPO_ROOT });
}

const app = await buildApp({ db: handle.db, config, services });
const runsBackground = role !== "api";

// Time-driven transitions (competitions, reminders, expiry…). A lease makes each minute's ticks run on one instance only.
const TICKS: [string, (db: typeof handle.db) => Promise<unknown>][] = [
  ["competition", tickCompetitions], ["fulfillment", tickFulfillment], ["verification", tickVerification],
  ["booking", tickBookings], ["crm", tickCrm], ["loyalty", tickLoyalty], ["growth", tickGrowth], ["affiliate", tickAffiliates],
  ["job-prune", pruneJobs],
];
let ticking = false;
const tick = runsBackground ? setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    if (!(await acquireTickLease(handle.db))) return; // another instance has this minute
    // Each job runs on its own: one failing never stops the others.
    for (const [name, run] of TICKS) await run(handle.db).catch((e) => app.log.error({ err: e }, `${name} tick failed`));
  } catch (e) {
    app.log.error({ err: e }, "scheduler lease failed");
  } finally {
    ticking = false;
  }
}, 60_000) : null;

// Durable job queue worker (emails, broadcast fan-out). Safe to run in several instances.
const stopWorker = runsBackground ? startWorker(handle.db, buildJobHandlers(handle.db, config, services), (msg, err) => app.log.error({ err }, msg)) : () => {};

// The worker role serves only a liveness endpoint (same path, so the image's healthcheck works unchanged).
const healthOnly = role === "worker" ? createServer((req, res) => {
  const ok = req.url === "/api/v1/health";
  res.writeHead(ok ? 200 : 404, { "content-type": "application/json" }).end(JSON.stringify(ok ? { status: "ok", role } : { error: "not_found" }));
}) : null;

const shutdown = async () => {
  if (tick) clearInterval(tick);
  stopWorker();
  healthOnly?.close();
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

if (healthOnly) {
  await new Promise<void>((r) => healthOnly.listen(config.port, config.host, r));
  app.log.info(`VYBE worker ready (ticks + job queue; health on http://${config.host}:${config.port}/api/v1/health, db: ${handle.driver})`);
} else {
await app.listen({ port: config.port, host: config.host });
app.log.info(
  `VYBE API ready (role: ${role})  on http://${config.host}:${config.port} (db: ${handle.driver}, storage: ${services.storage.name}, media processor: ${services.processor.name}, moderation: ${services.moderation.name} [MOCK], email: ${services.email.name}${services.email.name.startsWith("mock") ? " [MOCK - see /dev/mail]" : ""}) - docs at /api/docs`,
);
}
if (config.env === "production" && services.email.name.startsWith("mock")) app.log.warn("EMAIL PROVIDER IS A MOCK: no emails leave this server. Configure a real provider before launch (docs/integrations.md).");
