# Production readiness

Date: 1 December 2026, at the end of Expansion X6. This is the go/no-go list for a public launch. It's a living document: update it as items close.

## Verdict

- **Ready for a staging deployment and a closed beta** with invited businesses and testers, with the mocked providers clearly labelled (as they are in the app).
- **Not ready for a public launch yet.** The blockers below are mostly external: providers to choose and connect, a staging environment to measure, and legal and security reviews. Very little engineering remains.

## Engineering status

| Area | Status | Evidence |
|---|---|---|
| Typecheck, unit and API tests | Green | 150 domain tests and 273 API tests (PGlite locally; CI also runs the API suite on Postgres 16) |
| End-to-end | Green | 30 Playwright tests (desktop and phone), 3 consecutive full runs on a production build |
| Accessibility (automated) | Green | axe WCAG 2.1 A/AA on 62 pages, 0 violations; in CI |
| Phone layouts | Green | 35 pages at 412 px with no sideways scrolling; in CI |
| Route security | Green | Inventory tests: anonymous writes, anonymous reads, tenant isolation, kill switches (`x6.test.ts`) |
| Privacy | Green | Data export and account deletion. Every user-linked column has a reviewed decision, and a test enforces it. |
| CI pipeline | Green | The web Docker image build had failed on every push since M8 (it was missing `tsconfig.base.json`). Fixed in X6. The next run found two failures that only show on CI's Linux Chromium (a code block not reachable by keyboard, a 3 px phone overflow); both are fixed. Run #9 (`dabbb02`, 1 December 2026) passed every job: typecheck and tests, API on Postgres 16, Playwright 30/30, both images. GitHub warns that the workflow's actions run on Node 20, which is being retired; move them to current versions. |
| Background processing | Ready | Separate `worker` role; minute ticks run once across instances (lease); queue pruning; scheduler-lag metric |
| Deployment and rollback | Documented | [deployment.md](deployment.md): release order, flag → image → schema rollback, scripts for 0007–0011 tested on a fresh database |
| Performance | Measured locally only | In-process latency is fine. The HTTP load test showed 0 errors at saturation, but on the single-connection dev database. **Staging numbers are needed.** |

## Blockers for a public launch

| # | Blocker | Owner | Why it matters | What "done" looks like |
|---|---|---|---|---|
| 1 | **Email provider** | Engineering + you (choose: Postmark, SES, Resend…) | Verification, password reset, booking and prize emails go to a dev outbox today. Accounts can't be recovered. | Adapter connected, domain authenticated (SPF, DKIM, DMARC), bounces handled |
| 2 | **Staging on Postgres and object storage, then the load test** | Engineering | Capacity, connection-pool sizing and media serving are unmeasured | 200 virtual users for 10 minutes: p95 under 500 ms and under 0.5% errors; media through a CDN |
| 3 | **Moderation provider or staffed review** | You | Uploads are checked by a labelled mock; only the human queue is real | A provider (e.g. Hive, AWS Rekognition) or a staffed moderation rota with response targets |
| 4 | **External penetration test** | You (vendor) | The internal reviews ([security-review.md](security-review.md)) aren't a substitute | Report with no open high or critical findings |
| 5 | **Legal review per launch market** | You (counsel) | Competitions and prizes, loyalty programs, ads disclosure, creator earnings, data protection (DPIA, retention periods, terms and privacy policy) | Sign-off per country, with country policies set in Admin → Policies |
| 6 | **Live video** | You (choose: Mux, IVS, Cloudflare Stream) or decide | Live and replays are simulated | Provider connected, **or** live flags switched off at launch |
| 7 | **Manual accessibility pass** | Engineering / QA | Automated checks find about a third of issues | Keyboard-only and screen-reader walk-throughs (including Arabic and Urdu) |

## Not blockers, if launched as labelled

These features work today and say clearly that money doesn't move yet:
- **Payments and payouts:**
  - ad spend is recorded on Billing statements but not charged;
  - creator earnings and cash prizes are recorded in Earnings but not paid out;
  - booking deposits are off.

  Launching without them is a business decision. Charging or paying out needs a payment provider (Stripe Connect was recommended in X0).
- **KYB:** business verification is manual staff review.
- **SMS:** phone verification isn't offered.
- **Translation:** "See translation" shows "unavailable" in production until a provider is connected. Arabic and Urdu interface text needs professional review.
- **Calendar sync** for bookings (OAuth).

## Launch-day switches

Every expansion feature has a flag (Admin → Feature flags). Suggested launch state:
- **On:** everything that doesn't depend on a missing provider.
- **Off, or staff only, until its provider is live:** `live_shopping` and live itself (if there's no video provider), and `content_translation` (until a provider is connected).
- **Percentage or country rollout:** new or riskier features, e.g. `communities` or `competition_formats` with public voting, rolled out by percentage or one country first.

## Monitoring to set up on day one

- Alerts:
  - 5xx rate above 1% for 5 minutes;
  - p95 latency above 1 s;
  - readiness failing;
  - `vybe_scheduler_last_tick_seconds` above 300;
  - `vybe_jobs_oldest_queued_seconds` above 300;
  - any `vybe_jobs{status="dead"}` increase.
- Error tracking (e.g. Sentry) for the API and web; log shipping for the structured JSON logs.
- A weekly restore test of the database backup during the first month.
