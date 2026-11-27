import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import * as schema from "./schema";

export type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

export interface DbHandle {
  db: Db;
  driver: "postgres" | "pglite";
  migrate(): Promise<void>;
  close(): Promise<void>;
}

export const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../migrations");

export interface CreateDbOptions {
  /** postgres:// URL. When empty, an embedded PGlite database is used (development/tests only). */
  databaseUrl?: string;
  /** Directory for PGlite data. Use "memory://" for an ephemeral database. */
  pgliteDir?: string;
}

export function createDb(opts: CreateDbOptions = {}): DbHandle {
  if (opts.databaseUrl) {
    const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 10 });
    const db = drizzlePg(pool, { schema });
    return {
      db: db as unknown as Db,
      driver: "postgres",
      migrate: () => migratePg(db, { migrationsFolder: MIGRATIONS_DIR }),
      close: () => pool.end(),
    };
  }
  const dir = opts.pgliteDir ?? "memory://";
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzlePglite(client, { schema });
  return {
    db: db as unknown as Db,
    driver: "pglite",
    migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_DIR }),
    close: () => client.close(),
  };
}

/** Resolve connection from environment (DATABASE_URL, PGLITE_DIR relative to the repo root). */
export function createDbFromEnv(rootDir: string): DbHandle {
  const url = process.env.DATABASE_URL?.trim();
  if (url) return createDb({ databaseUrl: url });
  const dir = process.env.PGLITE_DIR?.trim() || ".data/pglite";
  return createDb({ pgliteDir: dir.startsWith("memory://") ? dir : resolve(rootDir, dir) });
}

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
