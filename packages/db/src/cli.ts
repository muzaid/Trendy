import { sql } from "drizzle-orm";
import { createDbFromEnv, REPO_ROOT } from "./client";
import { seed } from "./seed";

const command = process.argv[2];

async function main() {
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
    if (!["migrate", "seed", "reset"].includes(command ?? "")) {
      console.error("Usage: cli.ts <migrate|seed|reset>");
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
