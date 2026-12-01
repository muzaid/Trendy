# Security review — Milestone 8

Scope: the API (`services/api`), the web app (`apps/web`), configuration and deployment artifacts. Method: read every module's auth and validation, test the risky paths, and run `pnpm audit --prod`. This is an internal engineering review, **not a penetration test or a compliance certification**.

## Findings fixed in M8

| # | Finding | Severity | Fix | Test |
|---|---|---|---|---|
| 1 | `trustProxy: true` let any client set `X-Forwarded-For` and pick its own IP, which bypassed per-IP rate limits (login brute-force protection). | High | `TRUST_PROXY` setting, default `loopback`. Staging compose uses `loopback,uniquelocal`. A number means "trust N hops". | `ops.test.ts` — spoofed XFF is ignored |
| 2 | `COOKIE_SECURE` unset was parsed as `false`, so production session cookies were sent without `Secure`. | High | Unset now means "Secure in production". | `ops.test.ts` — production config |
| 3 | Production could start on the embedded dev database if `DATABASE_URL` was missing. | Medium | Startup fails: "DATABASE_URL is required in production". | `ops.test.ts` |
| 4 | Web responses had no Content-Security-Policy and no HSTS. | Medium | CSP on every page (`frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`, `connect-src 'self'`); HSTS in production. | Checked in the browser |
| 5 | No way to see request rates or errors without reading logs. | Low | `/api/v1/metrics` (Prometheus) by route pattern — no ids or personal data in labels. Needs `METRICS_TOKEN` in production, otherwise 404. | `ops.test.ts` |
| 6 | Carrier webhook signature could appear in request logs. | Low | `x-vybe-signature` added to log redaction (with cookies and authorization). | — |

## Controls confirmed (unchanged)

- **Authentication**:
  - scrypt password hashes;
  - opaque session tokens, stored hashed;
  - httpOnly, SameSite=Lax cookies;
  - authenticator-app (TOTP) two-step verification;
  - step-up for payouts and admin actions;
  - staff MFA required in production.
- **Authorization**: every business-scoped route checks the caller's membership and role permission on the server. Cross-tenant access returns 404 (no existence leak). IDOR tests cover each module.
- **Validation**: zod schemas on every request body, query and parameter. Uploads are type- and size-checked, and probed with ffmpeg when available.
- **CSRF**: browser requests that change data must carry an allowed `Origin`.
- **Rate limits**: global and per-route (auth, comments, messages, reports).
- **Secrets**: environment-only. Production refuses to start without `SESSION_SECRET` (32+ chars), `FULFILLMENT_DATA_KEY` and `CARRIER_WEBHOOK_SECRET`.
- **Sensitive data**: winners' claim data is AES-256-GCM encrypted at rest and shown only to people who need it. Every view is audit-logged.
- **Audit log**: privileged actions are recorded (moderation, enforcement, policy changes, payouts, claim-data views).

## Dependency audit

`pnpm audit --prod --audit-level high` reports no high or critical advisories. CI runs it on every push.

## Accepted risks and follow-ups

| Item | Why it's accepted now | Follow-up |
|---|---|---|
| CSP allows `'unsafe-inline'` scripts and styles | Needed by Next.js inline bootstrap without per-request nonces. `frame-ancestors`, `object-src` and `connect-src` still limit the damage. | Move to nonce-based CSP via middleware. |
| `img-src https:` | Business logos and avatars can be external URLs. | Proxy or re-host images; then narrow to own CDN. |
| Mock providers (email, media, live, moderation, carrier, payments) | Clearly labelled in the UI and docs; none handles real money or messages. | Each real adapter needs its own review before launch. |
| No automated KYB, no payment provider | Business verification is manual staff review. Ad spend is shown, not charged. | Integrate a KYB vendor and a payment provider with PCI scope kept at the provider (hosted fields). |
| Local disk media storage | Staging only. | Object storage with signed URLs and a CDN. |
| No WAF or bot protection | Rate limits only. | Put the public edge behind a WAF/CDN. |
| Not yet tested against real Postgres locally | CI's `postgres` job runs the full API suite on Postgres 16. | Watch the first CI run. |

Before any public launch: an external penetration test, a privacy/legal review per market (competitions, prizes, tax, age rules), and a data-protection impact assessment.

# Security and privacy review — Expansion X6

Scope: everything added in X1–X5 (44 new tables, and the API grew to 369 routes) and how the features interact. Method:
- automated inventories that run on every CI build (below);
- reading each new module's access checks;
- tests for the risky paths.

Again, this is an internal engineering review. It is **not** a penetration test or a compliance certification.

## Automated checks added (`services/api/test/x6.test.ts`)

| Check | What it proves |
|---|---|
| Anonymous write sweep | Every one of the ~220 data-changing routes is called anonymously, with input validation switched off so the request reaches the handler. Each must answer 401, 403 or 404 unless it's on a reviewed list of 20 public routes (sign-in, view counts, signed postbacks, unsubscribe). Adding a public route now needs a test change. |
| Anonymous read sweep | List endpoints that answer without signing in must be on a reviewed list of 23. |
| Tenant isolation sweep | A regular user calling every Studio read (`/businesses/:id/…`) for another business, and every admin read, never gets data. Exceptions: the 6 public business sections (videos, products, reviews, communities, achievements, loyalty summary). |
| Kill switches | 17 features: switched off, each one's routes answer 404; switched on, they work again. The remaining 9 flags are write-only or client-side, and are listed in the test. |
| Privacy data map | Every column in the schema that references a user (99 today) must have an export decision and a deletion decision. A new table can't forget either. |
| Abuse limits | Sign-in brute force gets 429 after the limit. Account deletion is limited. Unsigned or wrongly signed postbacks get 403. Bodies over 1 MB get 413. |

## Findings fixed in X6

| # | Finding | Severity | Fix | Test |
|---|---|---|---|---|
| 1 | No way for a person to get a copy of their data or delete their account. This was planned for M7 but never built, and is required under UK GDPR, the EU GDPR and similar laws in the launch markets. | High | Settings → Your data: **Download my data** (JSON) and **Delete account** (password + typed confirmation + step-up; blocked while the person owns an active business, is staff, or has a prize in delivery). Deletion anonymizes the account and removes or hides personal content. Records other people rely on are kept without identifying the person. | `x6.test.ts`, `e2e/x6.spec.ts` |
| 2 | With several API instances, every instance ran the minute ticks. Reminders, expiries and state transitions could run twice at once. | Medium | A lease row makes each minute's ticks run once across all instances. There is a new worker process role. | `x6.test.ts` (concurrent lease race) |
| 3 | Live presence and product taps stored an anonymous viewer's **raw IP address** when the browser sent no viewer key. | Medium | A salted hash is stored instead, as elsewhere. | Code review; covered by existing live tests |
| 4 | Turning off Communities or Challenge Chains hid the forms, but their read endpoints still returned data. A kill switch wouldn't fully stop abuse. | Medium | Every route in both features checks its flag. | Kill-switch test |
| 5 | `db:seed` and `db:reset` had no production guard. A mistaken command could load demo accounts with a published password into production, or drop every table. | Medium | Both refuse under `NODE_ENV=production` unless explicitly allowed (staging only). | Code review |
| 6 | The job queue table grew forever. | Low | Finished jobs are pruned after 14 days, dead ones after 90. | `x6.test.ts` |
| 7 | Two accessibility issues in Studio (unnamed links, invalid tab markup) and two phone layouts that scrolled sideways. | Low | Fixed; the sweeps now run in CI. | `e2e/x6.spec.ts`, `e2e/mobile.spec.ts` |

## What deletion keeps, and why

The full list is `USER_DATA_MAP` in `services/api/src/modules/privacy.ts`. In summary:
- **Kept, no longer identifying the person:** prize and fulfilment records (legal and tax), competition entries, votes and results (results must stay consistent), bookings in the past (the business's records), conversations with businesses, support cases and enforcement history (repeat-abuse checks), consent records (proof for messages already sent), loyalty ledgers, collaboration and commission records, and audit logs.
- **Deleted or hidden:** profile details, sessions and security factors, notifications, likes, saves, follows, subscriptions, feed preferences, comments, live chat, reviews, community posts and memberships, chain responses and invitations, creator profile and applications, public winner listings, personal videos and viewer-keyed counting rows.
- **Cancelled:** upcoming bookings.
- **Ended:** creator codes and team memberships.
- **Unlinked:** a business's CRM record of the person. The business is responsible for that record and can erase it in Studio.

Encrypted claim data is still purged 30 days after a case closes (M5).

## Accepted risks (added in X6)

| Item | Why it's accepted now | Follow-up |
|---|---|---|
| Deletion is immediate, with no grace period | Simple and predictable; the person is warned and must type DELETE. | Consider a 14-day grace period with "cancel deletion" after launch feedback. |
| Export is synchronous JSON, capped at 5,000 rows per table | Fine for today's data volumes. | Move to a queued export with an emailed link when accounts get large. |
| Staff accounts can't self-delete | Staff access is managed by administrators. | An admin tool for closing staff accounts. |
| Retention periods aren't defined for most kept records | They need a legal decision per market. | Legal review sets periods. A scheduled purge then follows the same data map. |
| Flags are cached for 15 seconds per process | It keeps flag checks cheap. | Acceptable for a kill switch. Document it in the incident runbook. |

The pre-launch requirements are unchanged: an external penetration test, a privacy and legal review per market, and a data-protection impact assessment. See [production-readiness.md](production-readiness.md).
