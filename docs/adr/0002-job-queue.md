# ADR 0002 — Durable job queue on PostgreSQL (instead of Redis, for now)

- **Status:** Accepted (M6)
- **Date:** 2026-11-28

## Context
The Build Brief calls for "Redis plus queue workers for notifications, media processing, analytics aggregation and scheduled campaign jobs". Milestone 6 needs background work:
- notification emails, with retries;
- broadcast fan-out to many recipients;
- scheduled broadcasts.

The development machine has no Redis or Docker (see ADR 0001), and the test suite runs against in-process PGlite.

Two properties matter most:
1. **No lost or phantom jobs.** A broadcast that is scheduled must always be sent. An email must never be queued for a notification that was rolled back.
2. **No duplicates.** Retried jobs and repeated worker ticks must never send twice.

## Decision
Use a `jobs` table in PostgreSQL behind a small `JobQueue` interface (`services/api/src/lib/jobs.ts`):
- **Transactional enqueue (outbox pattern).** Jobs are inserted in the same transaction as the data that causes them, for example the broadcast row or the notification's delivery row.
- **Claiming.** Workers claim jobs with `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`. Several API instances can run workers at once.
- **Retries.** Failed jobs retry with exponential backoff (30 s, 2 min, 8 min…). After `max_attempts` a job becomes `dead` and its handler's `onFailure` runs; for an email, that marks the delivery `failed`.
- **Stuck jobs.** A `running` job whose worker died is re-queued after 5 minutes.
- **Idempotent enqueue.** `dedupe_key` is unique, so a second enqueue of the same job is a no-op.
- **Idempotent handlers.** For example, an email delivery is skipped if it is no longer `queued`. Broadcast fan-out relies on per-user notification dedupe keys.

The API process runs a worker loop every 2 seconds. Tests call `runJobs()` directly, passing in a simulated clock time.

## Consequences
- Zero extra infrastructure locally. All 135 API tests exercise the real queue semantics.
- **Throughput:** Postgres comfortably handles thousands of jobs per minute. If broadcast volume needs more, a Redis/BullMQ (or SQS) adapter can replace `enqueue`/`runJobs` without touching the handlers. Keeping the outbox insert in Postgres keeps the atomicity guarantee.
- **Scheduling:** competition and fulfilment ticks still use simple intervals. A `fulfillment.tick` job type exists, so a deployment can move them onto the queue.
- **Revisit** at M8 (staging deploy), once real load numbers exist.
