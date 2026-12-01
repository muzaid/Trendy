import { jobs, type Db } from "@vybe/db";
import { and, eq, inArray, lt, sql } from "drizzle-orm";

/**
 * Leader election for the minute ticks (competition transitions, reminders, expiry…).
 *
 * Several API or worker instances may run at once, but each tick must run once. The lease is a single row in the
 * jobs table (type `scheduler_lease`, status `done`, so the job worker never claims it). An instance runs the
 * ticks only if it moves the lease's `run_at` forward with an atomic compare-and-set; everyone else skips.
 */
export const LEASE_KEY = "scheduler:minute-tick";
const LEASE_TYPE = "scheduler_lease";

export async function acquireTickLease(db: Db, now = new Date(), minGapMs = 55_000) {
  await db.insert(jobs).values({ type: LEASE_TYPE, payload: {}, status: "done", runAt: new Date(0), dedupeKey: LEASE_KEY, maxAttempts: 1 }).onConflictDoNothing();
  const won = await db.update(jobs).set({ runAt: now, updatedAt: now })
    .where(and(eq(jobs.dedupeKey, LEASE_KEY), lt(jobs.runAt, new Date(now.getTime() - minGapMs))))
    .returning({ id: jobs.id });
  return won.length > 0;
}

/** When the ticks last ran (any instance), or null if they never have. */
export async function lastTickAt(db: Pick<Db, "select">) {
  const [row] = await db.select({ runAt: jobs.runAt }).from(jobs).where(eq(jobs.dedupeKey, LEASE_KEY));
  return row && row.runAt.getTime() > 0 ? row.runAt : null;
}

/** Keep the queue table small: finished jobs after 14 days, dead ones after 90 (they stay visible for investigation). */
export async function pruneJobs(db: Db, now = new Date()) {
  const day = 86_400_000;
  const done = await db.delete(jobs).where(and(eq(jobs.status, "done"), lt(jobs.updatedAt, new Date(now.getTime() - 14 * day)), sql`${jobs.type} <> ${LEASE_TYPE}`)).returning({ id: jobs.id });
  const dead = await db.delete(jobs).where(and(inArray(jobs.status, ["dead"]), lt(jobs.updatedAt, new Date(now.getTime() - 90 * day)))).returning({ id: jobs.id });
  return { done: done.length, dead: dead.length };
}

export type ProcessRole = "all" | "api" | "worker";
export function processRole(v = process.env.PROCESS_ROLE): ProcessRole {
  const r = (v ?? "all").trim().toLowerCase();
  if (r === "all" || r === "api" || r === "worker") return r;
  throw new Error(`PROCESS_ROLE must be all, api or worker (got "${v}")`);
}
