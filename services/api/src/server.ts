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
import { buildJobHandlers } from "./modules/messaging/jobs";

const config = loadConfig();
dataKey(); // fail fast: production refuses to start without FULFILLMENT_DATA_KEY
const handle = createDbFromEnv(REPO_ROOT);
const services = await createServices(config, REPO_ROOT);

await handle.migrate();
if (handle.driver === "pglite" && config.env !== "production") {
  // Local convenience: an empty embedded database is seeded automatically.
  await seed(handle.db, { log: (m) => console.log(`[seed] ${m}`), mediaDir: config.mediaDir, rootDir: REPO_ROOT });
}

const app = await buildApp({ db: handle.db, config, services });

// Time-driven competition transitions (scheduled → active → closed). Production: a scheduled job.
const TICKS: [string, (db: typeof handle.db) => Promise<unknown>][] = [
  ["competition", tickCompetitions], ["fulfillment", tickFulfillment], ["verification", tickVerification],
  ["booking", tickBookings], ["crm", tickCrm], ["loyalty", tickLoyalty], ["growth", tickGrowth], ["affiliate", tickAffiliates],
];
let ticking = false;
const tick = setInterval(async () => {
  if (ticking) return;
  ticking = true;
  // Each job runs on its own: one failing never stops the others.
  for (const [name, run] of TICKS) await run(handle.db).catch((e) => app.log.error({ err: e }, `${name} tick failed`));
  ticking = false;
}, 60_000);

// Durable job queue worker (emails, broadcast fan-out). Safe to run in several instances.
const stopWorker = startWorker(handle.db, buildJobHandlers(handle.db, config, services), (msg, err) => app.log.error({ err }, msg));

const shutdown = async () => {
  clearInterval(tick);
  stopWorker();
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.port, host: config.host });
app.log.info(
  `VYBE API ready on http://${config.host}:${config.port} (db: ${handle.driver}, storage: ${services.storage.name}, media processor: ${services.processor.name}, moderation: ${services.moderation.name} [MOCK], email: ${services.email.name}${services.email.name.startsWith("mock") ? " [MOCK - see /dev/mail]" : ""}) - docs at /api/docs`,
);
if (config.env === "production" && services.email.name.startsWith("mock")) app.log.warn("EMAIL PROVIDER IS A MOCK: no emails leave this server. Configure a real provider before launch (docs/integrations.md).");
