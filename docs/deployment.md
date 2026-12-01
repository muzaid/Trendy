# Deployment and rollback runbook

**Status: artifacts only.** The Dockerfiles, the compose file and the CI image builds are in the repo. Nothing is deployed yet. Before launch, also read [production-readiness.md](production-readiness.md): it lists what still blocks a public launch.

## What's in the repo

| File | Purpose |
|---|---|
| `services/api/Dockerfile` | API image: Node 24, pnpm and ffmpeg, with a media volume at `/data/media`. The same image runs the API and the worker (`PROCESS_ROLE`). Its container healthcheck uses `/api/v1/health`. |
| `apps/web/Dockerfile` | Web image: a production Next.js build. `API_ORIGIN` is a build argument: where the web server proxies `/api`. |
| `docker-compose.staging.yml` | Postgres 16, the API (`PROCESS_ROLE=api`), the worker (`PROCESS_ROLE=worker`) and the web app, on one host. |
| `.github/workflows/ci.yml` | Typecheck, tests, the web build and a dependency audit. Also: the API tests on real Postgres 16, the Playwright suite and both image builds (not pushed). |
| `docs/expansion/rollback-00NN.sql` | Reverses each expansion migration (0007–0011). |

## Processes

The API image runs in one of three roles, set with `PROCESS_ROLE`:

| Role | What it runs | Scale |
|---|---|---|
| `api` | HTTP only | As many as traffic needs, behind the load balancer |
| `worker` | The minute ticks and the job queue (emails, broadcast fan-out, ad settlement, reminders, expiries), plus a bare `/api/v1/health` | One or more. Each minute's ticks run once, whichever worker wins the lease; jobs are claimed with `FOR UPDATE SKIP LOCKED` |
| `all` (default) | Both, in one process | Local development and very small single-host setups |

- **What happens if the worker stops:**
  - the API keeps serving;
  - emails and scheduled transitions wait;
  - `vybe_scheduler_last_tick_seconds` and `vybe_jobs_oldest_queued_seconds` rise;
  - readiness fails only when a due job has waited more than 15 minutes.
- **Alerts:**
  - scheduler last tick older than 5 minutes;
  - oldest queued job older than 5 minutes;
  - any dead jobs.

## Configuration

Secrets come from the environment only. Never commit `.env` files. [`.env.example`](../.env.example) lists every setting with comments.

| Setting | Required in production | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres 16. Production refuses to start without it. |
| `SESSION_SECRET` | yes | 32+ characters. |
| `FULFILLMENT_DATA_KEY` | yes | 64 hex characters (AES-256-GCM for winners' claim data and TOTP secrets). Losing it makes that data unreadable: keep it in the secret store, with a backup. |
| `CARRIER_WEBHOOK_SECRET` | yes | HMAC for the carrier webhook. |
| `WEB_ORIGIN`, `PUBLIC_WEB_URL` | yes | Allowed browser origins (CSRF check) and the URL used in emails. |
| `METRICS_TOKEN` | recommended | Without it, `/api/v1/metrics` returns 404 in production. |
| `TRUST_PROXY` | when behind a proxy | Addresses or hop count of the proxies allowed to set `X-Forwarded-For`. Never `true`. |
| `PROCESS_ROLE` | yes | `api` or `worker` (see above). |
| `REQUIRE_STAFF_MFA` | — | Defaults to true in production. |
| `TRANSLATION_PROVIDER` | — | `none` in production until a real provider is connected (`mock` is refused). |
| `RATE_LIMIT_AUTH_PER_MIN`, `RATE_LIMIT_GLOBAL_PER_MIN` | — | Per client IP; defaults 10 and 600. |
| `ALLOW_DEMO_SEED`, `ALLOW_DB_RESET` | never in production | `db:seed` and `db:reset` refuse to run with `NODE_ENV=production` unless these are set (staging only). |

## Run staging on one host

1. Create `.env.staging` next to the compose file (never commit it):

   ```dotenv
   POSTGRES_PASSWORD=<random>
   SESSION_SECRET=<64 hex chars>
   FULFILLMENT_DATA_KEY=<64 hex chars>
   CARRIER_WEBHOOK_SECRET=<random>
   METRICS_TOKEN=<random, 16+ chars>
   PUBLIC_WEB_URL=https://staging.example.com
   ```

   Generate each secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

2. Build and start: `docker compose -f docker-compose.staging.yml --env-file .env.staging up -d --build`. The API applies migrations on start. The worker starts once the API is healthy, so only one process migrates a fresh database.

3. Optionally, load demo data into **staging only**:

   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging exec -e ALLOW_DEMO_SEED=true api pnpm db:seed
   ```

   The demo accounts share a published password. Restrict access to staging (for example, basic auth at the proxy) before sharing the URL.

4. Put a TLS reverse proxy (Caddy, nginx or a cloud load balancer) in front of the web container on port 3000. Only the web port is public: the web server proxies `/api` to the API on the internal network.

## Check a deployment

- `GET /api/v1/health/ready` returns 200 when the database answers and no due job has waited more than 15 minutes; otherwise 503. `checks.scheduler.lastTickSeconds` shows when the ticks last ran.
- `GET /api/v1/metrics` with `Authorization: Bearer $METRICS_TOKEN` returns Prometheus metrics.
- Every response carries `x-request-id`. Pass one in to trace a request through the logs.
- Smoke test:
  1. sign in;
  2. open the feed, a business page, Studio and the admin area (staff need two-step verification);
  3. switch a feature flag off and on again in Admin → Feature flags.
- Load test: `LOAD_BASE_URL=https://staging.example.com LOAD_VUS=50 LOAD_SECONDS=120 pnpm --filter @vybe/api load` (see [performance.md](performance.md)).

## Release procedure

1. CI is green on the commit: typecheck, unit and API tests on PGlite and Postgres 16, Playwright, the image builds and the audit.
2. Tag the images with the commit SHA. Never deploy `latest`.
3. Take a database backup (or confirm the point-in-time recovery window).
4. Deploy the API first: it migrates. Then the worker, then the web app.
5. Watch for 15 minutes: the 5xx rate, p95 latency, readiness, scheduler lag and dead jobs.

## Rollback

Use the lightest option that stops the problem:

1. **Feature flag (seconds).** Admin → Feature flags → set the feature to `off`. The routes answer 404 as if the feature didn't exist, and the web app hides it. Every expansion feature has a flag, and `x6.test.ts` checks that each switch works. Flags are cached for 15 seconds per process.
2. **Previous image (minutes).** Redeploy the previous SHA tag for the API, worker and web. The expansion migrations are additive, so older code runs on the newer schema.
3. **Schema rollback (last resort; loses that milestone's data).** Apply the rollback scripts newest first. Each runs in a transaction and removes its migration's journal row, so the migration re-applies on the next deploy:

   ```bash
   psql "$DATABASE_URL" -f docs/expansion/rollback-0011.sql   # X5
   psql "$DATABASE_URL" -f docs/expansion/rollback-0010.sql   # X4
   # … 0009 (X3), 0008 (X2), 0007 (X1)
   ```

   Deploy the matching older image first, because current code needs the newer columns. Back up first; the dropped tables' data is gone.

X6 adds no migration.

## Backups

- **Database:**
  - Managed Postgres with point-in-time recovery (preferred), or a nightly `pg_dump` to off-host storage.
  - Test a restore before launch, and then quarterly.
- **Media:** back up the `media` volume until object storage replaces it.
- **Secrets:** `FULFILLMENT_DATA_KEY` must be backed up separately from the database. Restoring the database without the key loses claim data and authenticator secrets.

## Production differences (not built)

- Managed Postgres, object storage with a CDN, and a transcoding provider instead of local disk.
- Real email, payment, KYB, live video and moderation providers, each with its own security review (see [security-review.md](security-review.md)).
- An image registry push and a deploy step in CI, with manual approval.
- Error tracking and log shipping. The logs are already structured JSON, with cookies, authorization and signatures redacted.
