import { jobs, type Db, type Job } from "@vybe/db";
import { and, eq, lt, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

/**
 * Durable job queue on Postgres (see docs/adr/0002-job-queue.md).
 * - Enqueue inside the same transaction as the data change (transactional outbox: no lost or phantom jobs).
 * - Workers claim with FOR UPDATE SKIP LOCKED, so several API instances can run workers safely.
 * - Failures retry with exponential backoff; after maxAttempts the job is "dead" and its handler's onFailure runs.
 * - dedupeKey (unique) makes enqueueing idempotent.
 */
export async function enqueue(tx: Tx, type: string, payload: Record<string, unknown>, opts: { runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {}) {
  const [row] = await tx.insert(jobs).values({
    type, payload, runAt: opts.runAt ?? new Date(), dedupeKey: opts.dedupeKey ?? null, maxAttempts: opts.maxAttempts ?? 5,
  }).onConflictDoNothing().returning({ id: jobs.id });
  return row?.id ?? null;
}

export interface JobHandler {
  run(job: Job): Promise<void>;
  /** Called once when the job is given up on (after its last attempt). */
  onFailure?(job: Job, error: Error): Promise<void>;
}
export type JobHandlers = Record<string, JobHandler>;

/** Backoff: 30s, 2m, 8m, 32m… capped at 6h. */
export const backoffMs = (attempt: number) => Math.min(30_000 * 4 ** Math.max(0, attempt - 1), 6 * 3_600_000);

const STUCK_AFTER_MS = 5 * 60_000;

/** Claim and run up to `limit` due jobs. Returns counts (used by tests and logs). */
export async function runJobs(db: Db, handlers: JobHandlers, opts: { limit?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  // Recover jobs whose worker died mid-run.
  await db.update(jobs).set({ status: "queued", lockedAt: null }).where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, new Date(now.getTime() - STUCK_AFTER_MS))));
  const claimed = ((await db.execute(sql`
    update ${jobs} set status = 'running', locked_at = ${now}, attempts = attempts + 1, updated_at = ${now}
    where id in (
      select id from ${jobs} where status = 'queued' and run_at <= ${now}
      order by run_at limit ${opts.limit ?? 50} for update skip locked
    ) returning *`)) as unknown as { rows: Record<string, unknown>[] }).rows;
  const result = { done: 0, retried: 0, dead: 0 };
  for (const raw of claimed) {
    const job = toJob(raw);
    const handler = handlers[job.type];
    try {
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      await handler.run(job);
      await db.update(jobs).set({ status: "done", lockedAt: null, lastError: null }).where(eq(jobs.id, job.id));
      result.done++;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (job.attempts >= job.maxAttempts) {
        await db.update(jobs).set({ status: "dead", lockedAt: null, lastError: err.message.slice(0, 500) }).where(eq(jobs.id, job.id));
        await handler?.onFailure?.(job, err).catch(() => {});
        result.dead++;
      } else {
        await db.update(jobs).set({ status: "queued", lockedAt: null, lastError: err.message.slice(0, 500), runAt: new Date(now.getTime() + backoffMs(job.attempts)) }).where(eq(jobs.id, job.id));
        result.retried++;
      }
    }
  }
  return result;
}

function toJob(r: Record<string, unknown>): Job {
  const d = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));
  return {
    id: String(r.id), type: String(r.type), payload: (typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload) as Record<string, unknown>,
    status: String(r.status), runAt: d(r.run_at)!, attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts),
    lockedAt: d(r.locked_at), lastError: (r.last_error as string | null) ?? null, dedupeKey: (r.dedupe_key as string | null) ?? null,
    createdAt: d(r.created_at)!, updatedAt: d(r.updated_at)!,
  };
}

/** Poll for due jobs. One tick at a time per process; overlapping ticks are skipped. */
export function startWorker(db: Db, handlers: JobHandlers, log: (msg: string, err?: unknown) => void, intervalMs = 2000) {
  let busy = false;
  const t = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await runJobs(db, handlers); } catch (e) { log("job worker tick failed", e); } finally { busy = false; }
  }, intervalMs);
  return () => clearInterval(t);
}
