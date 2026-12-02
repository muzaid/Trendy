import { sql } from "drizzle-orm";
import { createDbFromEnv, REPO_ROOT } from "./client";
import { ensureDemoCompetitor, seed } from "./seed";
import { seedMoreDemo } from "./seed-more";

const command = process.argv[2];

/**
 * Guards for servers that run with NODE_ENV=production (staging and production share the image):
 * - demo data needs ALLOW_DEMO_SEED=true (staging only: the demo accounts share a published password);
 * - reset drops every table and needs ALLOW_DB_RESET=drop-everything as well.
 */
export function guardCommand(cmd: string | undefined, env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== "production") return;
  if ((cmd === "seed" || cmd === "reset" || cmd === "demo-competitor" || cmd === "demo-more") && env.ALLOW_DEMO_SEED !== "true")
    throw new Error(`Refusing to ${cmd} with NODE_ENV=production. Demo data is for staging: set ALLOW_DEMO_SEED=true there, never in production.`);
  if (cmd === "reset" && env.ALLOW_DB_RESET !== "drop-everything")
    throw new Error("Refusing to reset (drop all tables) with NODE_ENV=production. Set ALLOW_DB_RESET=drop-everything if you really mean it.");
}

async function main() {
  guardCommand(command);
  const handle = createDbFromEnv(REPO_ROOT);
  const log = (m: string) => console.log(`[db] ${m}`);
  log(`driver: ${handle.driver}`);
  try {
    if (command === "reset") {
      log("Dropping all tables...");
      await handle.db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
      await handle.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
      await handle.db.execute(sql`CREATE SCHEMA public`);
    }
    if (command === "migrate" || command === "seed" || command === "reset") {
      await handle.migrate();
      log("Migrations applied.");
    }
    if (command === "seed" || command === "reset") {
      await seed(handle.db, { log, mediaDir: process.env.MEDIA_DIR || ".data/media", rootDir: REPO_ROOT });
    }
    if (command === "demo-competitor") {
      // Adds the ready-to-compete demo account to a database seeded before it existed.
      await ensureDemoCompetitor(handle.db, log);
    }
    if (command === "demo-more") {
      // Adds the second demo batch (more people, businesses, videos and competitions) to an existing database.
      await seedMoreDemo(handle.db, { log, mediaDir: process.env.MEDIA_DIR || ".data/media", rootDir: REPO_ROOT });
      await ensureDemoCompetitor(handle.db, log);
    }
    if (!["migrate", "seed", "reset", "demo-competitor", "demo-more"].includes(command ?? "")) {
      console.error("Usage: cli.ts <migrate|seed|reset|demo-competitor|demo-more>");
      process.exitCode = 1;
    }
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
