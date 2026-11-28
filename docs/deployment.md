# Deployment (staging runbook)

**Status: artifacts only.** The Dockerfiles, compose file and CI image builds are in the repo. Nothing is deployed yet, and the images are first built in GitHub Actions (there was no Docker on the development machine).

## What's in the repo

| File | Purpose |
|---|---|
| `services/api/Dockerfile` | API image: Node 20, pnpm, ffmpeg. Media volume at `/data/media`. The container healthcheck uses `/api/v1/health` (liveness). Point load-balancer readiness at `/api/v1/health/ready`. |
| `apps/web/Dockerfile` | Web image: production Next.js build. `API_ORIGIN` is a build argument (where the web server proxies `/api`). |
| `docker-compose.staging.yml` | Postgres 16, API and web on one host. |
| `.github/workflows/ci.yml` | Typecheck, tests, web build and dependency audit. API tests on real Postgres 16. Builds both images without pushing. |

## Run staging on one host

1. Create `.env.staging` next to the compose file. Never commit it.

   ```dotenv
   POSTGRES_PASSWORD=<random>
   SESSION_SECRET=<64 hex chars>
   FULFILLMENT_DATA_KEY=<64 hex chars>
   CARRIER_WEBHOOK_SECRET=<random>
   METRICS_TOKEN=<random, 16+ chars>
   PUBLIC_WEB_URL=https://staging.example.com
   ```

   `PUBLIC_WEB_URL` is also passed to the API as the allowed `WEB_ORIGIN`.

   Generate each secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

2. Build and start:

   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging up -d --build
   ```

   The API applies database migrations on start.

3. Optionally load demo data into **staging only** (never production):

   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging exec api pnpm db:seed
   ```

   The seed has no production guard of its own, so only run it against a staging database. The demo accounts share the password in `packages/db/src/seed.ts`, so restrict access to staging (for example, basic auth at the proxy) before sharing the URL.

4. Put a TLS reverse proxy (Caddy, nginx, or a cloud load balancer) in front of the web container on port 3000. Only the web port is public: the web server proxies `/api` to the API on the internal network. With a proxy on another host, set `TRUST_PROXY` to its address or hop count so rate limits see real client IPs.

## Check it

- `GET /api/v1/health/ready` returns 200 when the database answers and the job queue isn't stuck (oldest due job under 15 minutes). Otherwise it returns 503.
- `GET /api/v1/metrics` with `Authorization: Bearer $METRICS_TOKEN` returns Prometheus metrics. Without the token it returns 404 in production.
- Every response carries `x-request-id`. Pass one in to trace a request through logs.
- Sign in as a staff account: two-step verification is required (`REQUIRE_STAFF_MFA=true`).

## Backups and rollback

- **Database**: nightly `pg_dump` of the `db` service volume to off-host storage. Test a restore before relying on it. A managed Postgres with point-in-time recovery is preferred beyond staging.
- **Media**: back up the `media` volume (until object storage replaces it).
- **Rollback**: tag images per commit, redeploy the previous tag. Migrations are additive within a milestone; a migration that drops or renames columns needs its own rollback plan before it ships.

## Production differences (not built)

- Managed Postgres, object storage with a CDN, and a transcoding provider instead of local disk.
- Real email, payment, KYB, live and moderation providers, each with its own review (see [security-review.md](security-review.md)).
- Image registry push and a deploy step in CI, with manual approval.
- Error tracking and log shipping (the logs are already structured JSON).
