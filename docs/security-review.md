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
