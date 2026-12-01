# Expansion X6 — launch readiness: milestone report

Date: 1 December 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md). Go/no-go list: [production-readiness.md](../production-readiness.md).

X6 adds no product features beyond **Settings → Your data**. It is about whether the 25 additions work together and safely, and whether the platform can be deployed, watched and rolled back. There are no database changes (no migration).

## Summary

- **Ready:** staging and a closed beta.
- **Not ready:** a public launch, until 7 mostly external items close (see [production-readiness.md](../production-readiness.md)):
  - an email provider;
  - staging measurements on Postgres;
  - a moderation provider or a staffed review rota;
  - an external penetration test;
  - legal review per market;
  - a live video provider, or launching with live switched off;
  - a manual screen-reader pass.

## What was done

### Cross-feature integration and security

- **Automated route inventory** (`services/api/test/x6.test.ts`), run on every CI build:
  - **Anonymous writes:** all ~220 data-changing routes are called anonymously, with input validation bypassed so each request reaches its handler. All refuse (401, 403 or 404) except a reviewed list of 20 deliberately public routes.
  - **Anonymous reads:** only a reviewed list of 23 list endpoints answer without signing in.
  - **Tenant isolation:** a regular user gets nothing from another business's Studio endpoints or from the admin area.
  - **Kill switches:** each of 17 features answers 404 when switched off and works again when switched back on. The 9 remaining flags only guard writes or client screens, and are named in the test.
- **Fixed:**
  - Communities and Challenge Chains still served data with their flags off.
  - Live presence and product taps stored anonymous viewers' raw IP addresses.
  - `db:seed` and `db:reset` had no production guard.

### Privacy

- **Settings → Your data:**
  - **Download my data:** a JSON file of every record linked to the account. Secrets, hashes and encrypted fields are left out.
  - **Delete account:**
    - **Confirmation:** password, typing DELETE, and step-up if the person uses two-step verification.
    - **What happens:** personal content and activity are deleted or hidden, upcoming bookings are cancelled, team memberships and creator codes end, and the account is anonymized and signed out everywhere.
    - **What's kept:** prize, booking, support, enforcement and ledger records, without identifying the person.
    - **When it's blocked:** while the person owns an active business (they're linked to Team to transfer it), is staff, or has a prize being delivered.
- **A data map** decides export and deletion for each of the 99 user-linked columns. A test fails if a new table adds a user column without a decision.

### Operations

- **Worker process:** `PROCESS_ROLE=api|worker|all`.
  - The minute ticks used to run on every API instance, so reminders and transitions could run twice. A lease now makes them run once.
  - The staging compose file runs a separate worker.
  - The worker serves only a health check.
- **Monitoring:** readiness reports when the scheduler last ran; a new metric `vybe_scheduler_last_tick_seconds`; finished jobs are pruned (14 days; dead jobs after 90).
- **CI:** the web Docker image build had **failed on every push since M8**, because the image didn't include `tsconfig.base.json`. Fixed, and the failure and fix were reproduced locally. All test jobs (unit, Postgres 16, Playwright) were already passing on GitHub.
- **Runbook:** [deployment.md](../deployment.md) now covers:
  - the process roles and every setting;
  - the release order and a smoke test;
  - three rollback levels: feature flag, then previous image, then schema scripts 0011 → 0007;
  - backups, including the encryption key.

### Load and abuse

- **Latency check** (`pnpm --filter @vybe/api perf`) now covers the X1–X5 endpoints. They're all fast. The For You feed's p95 rose from 17.9 to 23.2 ms since M8 because of the new feed signals; watch it on staging.
- **HTTP load test** (`pnpm --filter @vybe/api load`), local results:
  - 20 users from one IP: the rate limiter returned 429 for two-thirds of requests, with no errors.
  - 50 users spread over IPs: 6,205 requests, 0 errors. The single-connection dev database was the bottleneck (p95 207 ms).

  Real capacity needs staging with Postgres; the targets are in [performance.md](../performance.md).
- **Abuse tests:** sign-in brute force gets 429, account deletion is limited, unsigned postbacks get 403, and bodies over 1 MB get 413.

### End-to-end, phone and accessibility

- `apps/web/e2e/x6.spec.ts`:
  - downloading data and deleting a fresh account through the UI;
  - an owner shown why they can't delete their account;
  - an axe WCAG 2.1 AA sweep over **62 pages** (public, consumer, Studio, admin).
- `apps/web/e2e/mobile.spec.ts`: **35 pages** must not scroll sideways at phone width.
- **Fixed:**
  - Studio Analytics thumbnail links had no name;
  - the Studio Inbox view switcher used invalid tab markup;
  - Discover's business cards were 19 px too wide on phones;
  - five Studio tables let a hidden header push the page 218 px sideways on phones.

## Tests

| Suite | Result |
|---|---|
| Domain | 150 passed |
| API | 273 passed (20 new in `x6.test.ts`) |
| End-to-end (Playwright, production build) | 30 passed (desktop and phone; 10 new), in 3 consecutive full runs, 2 of them on a freshly reset database |
| Accessibility (axe, automated) | 0 violations on 62 pages |
| Phone reflow (412 px) | 35 pages, no sideways scrolling |
| Typecheck | Clean |
| Worker role smoke test | Starts on a fresh database and serves only `/api/v1/health` (API routes return 404). The lease and pruning are covered by the API tests |

## Files

- **API:**
  - new `src/lib/scheduler.ts` (lease, pruning, process role);
  - new `src/modules/privacy.ts` (data map, export, deletion);
  - new `scripts/load.ts`;
  - changed:
    - `server.ts` (roles, lease);
    - `observability.ts` (scheduler in readiness and metrics);
    - `community.ts` (flag on every route);
    - `live.ts` and `live-shopping.ts` (hashed IPs);
    - `app.ts` (test-only validation bypass, privacy routes);
    - `scripts/perf.ts`.
- **DB:** `cli.ts` production guard for seed and reset.
- **Web:**
  - new `me/settings/privacy.tsx`;
  - fixes in Discover, Analytics, Inbox and five Studio tables;
  - `Dockerfile`.
- **Deploy:** `docker-compose.staging.yml` (worker service), `.env.example`.
- **Tests:** `services/api/test/x6.test.ts`, `apps/web/e2e/x6.spec.ts`, `apps/web/e2e/mobile.spec.ts`.
- **Docs:**
  - new `production-readiness.md`;
  - rewritten `deployment.md`;
  - X6 sections in `security-review.md`, `performance.md`, `accessibility.md` and `api.md`;
  - `security-and-compliance.md` updated.

## Known limits

- **Deletion is immediate:** there's no grace period.
- **Export:** it's synchronous and capped at 5,000 rows per table.
- **Retention periods for kept records:** they need legal input.
- **Load figures:** they come from the dev database. Staging numbers are still needed.
- **Accessibility:** the automated checks don't replace keyboard and screen-reader testing.
- **CI:** confirmed green on run #9 (`dabbb02`), after fixing two failures that only CI's Linux Chromium showed (see [accessibility.md](../accessibility.md)). The workflow's actions were then moved off Node 20 (checkout v7, setup-node v7, pnpm action-setup v6, upload-artifact v7, Docker setup-buildx v4 and build-push v7).

## Next

The expansion plan is complete (X0–X6). The next steps are the external items in [production-readiness.md](../production-readiness.md); most need your decisions or vendors.
