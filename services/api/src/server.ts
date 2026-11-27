import { createDbFromEnv, REPO_ROOT } from "@vybe/db";
import { seed } from "@vybe/db/seed";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createServices } from "./services";

const config = loadConfig();
const handle = createDbFromEnv(REPO_ROOT);
const services = await createServices(config, REPO_ROOT);

await handle.migrate();
if (handle.driver === "pglite" && config.env !== "production") {
  // Local convenience: an empty embedded database is seeded automatically.
  await seed(handle.db, { log: (m) => console.log(`[seed] ${m}`), mediaDir: config.mediaDir, rootDir: REPO_ROOT });
}

const app = await buildApp({ db: handle.db, config, services });

const shutdown = async () => {
  await app.close();
  await handle.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ port: config.port, host: config.host });
app.log.info(
  `VYBE API ready on http://${config.host}:${config.port} (db: ${handle.driver}, storage: ${services.storage.name}, media processor: ${services.processor.name}, moderation: ${services.moderation.name} [MOCK]) - docs at /api/docs`,
);
