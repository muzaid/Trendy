# Security, privacy & compliance

> VYBE does **not** claim any compliance certification. This is an engineering checklist plus placeholders that require qualified legal review per launch market.

## Implemented (M1)

- [x] Passwords hashed with scrypt (N=2^17 default, per-hash parameters); never logged or returned.
- [x] Opaque 256-bit session tokens; only an HMAC is stored; server-side revocation on logout; expiry.
- [x] Cookies: httpOnly, SameSite=Lax, Secure in production.
- [x] CSRF: JSON-only bodies + Origin allow-list on mutating requests + same-origin proxy.
- [x] Login timing equalised for unknown emails; generic credential error.
- [x] Rate limits: global and stricter on auth and invitations.
- [x] Tenant isolation: `requireBusinessAccess` on every business-scoped route; tests cover cross-business reads/writes and member-ID tampering.
- [x] Role anti-escalation (no one assigns a role ≥ their own; owner role never assignable; billing never grantable by override).
- [x] Suspended accounts cannot log in; suspended businesses become read-only.
- [x] Append-only audit log of privileged business actions (no secrets or message contents).
- [x] Age gate at registration; rejected applicants' birth dates are not stored.
- [x] Consent records (terms, privacy, marketing) with document version.
- [x] Security headers (helmet on API; nosniff, frame-deny, referrer & permissions policy on web). Logger redacts cookies.
- [x] Secrets only via environment; production refuses to start without `SESSION_SECRET`.

## Scheduled

| Item | Milestone |
|---|---|
| ~~Upload type/size validation~~ ✅ M2 (declared type + magic bytes + streaming size cap + duration check); malware scan and signed CDN URLs with the storage provider | M2/M8 |
| Content moderation adapter + report intake ✅ M2 (mock provider); review queue, appeals, enforcement M7 | M7 |
| ~~Server-side competition eligibility snapshots, versioned rules, auditable scoring~~ ✅ M4 — eligibility re-checked at award time; per-competition row locks for entries and finalisation; idempotent awards; staff-only evidence access | M4 |
| ~~Idempotent reward issuance, fulfillment state machine, evidence levels, dispute handling~~ ✅ M5 — DB-enforced reservation limits; actor-checked transitions with optimistic guards; append-only events; staff-only dispute resolution; HMAC-signed, replay-safe carrier webhook | M5 |
| ~~Winner publication consent; no sensitive fulfillment data in public views~~ ✅ M5 — consent-only listings with winner-chosen location level; claim data AES-256-GCM encrypted (`FULFILLMENT_DATA_KEY`), visible only to the sponsor's fulfilment team, every view audited, purged 30 days after closing; codes visible only to the winner; evidence images readable only by the case's winner, sponsor team and staff | M5 |
| ~~Marketing consent enforcement, quiet hours, frequency caps, opt-out for broadcasts~~ ✅ M6 — explicit per-business opt-in (following isn't consent); marketing email needs a consent record; never sent to under-18s; country policy honoured; per-business and per-person caps; suppression list; one-click signed unsubscribe; aggregate-only stats; businesses can't cold-DM; inbox spam limits and held messages; message contents never logged | M6 |
| ~~Email verification, password reset, new-login alerts~~ ✅ M6 — HMAC-stored single-use tokens (48 h / 30 min); no account enumeration; reset and password change revoke sessions; security notices can't be disabled; raw tokens never persisted | M6 |
| ~~MFA / step-up for admins, payouts and sensitive campaign changes~~ ✅ M7 — TOTP (encrypted secret, replay-safe, hashed single-use recovery codes, rate-limited single-use login challenges); staff MFA required when `REQUIRE_STAFF_MFA` (default in production); step-up for finalising results, broadcasting, team changes and ads. Payouts arrive with the payment provider (M8) and will use the same step-up | M7 |
| ~~Moderation review queue, appeals, enforcement~~ ✅ M7 — prioritised queue; immutable, audited, explained decisions; repeat-offender escalation; appeals reviewed by a different moderator; versioned admin-only country policy; live safety (18+ gate, chat filters, timeouts, emergency stop); ads only from verified businesses, never to minors, public ad library | M7 |
| ~~Data export, account deletion~~ ✅ X6 — Settings → Your data (JSON export; deletion by anonymization with a reviewed keep/delete decision for every user-linked column). Retention schedules for kept records still need legal review | X6 |
| Penetration test, dependency scanning, backups & incident runbook | M8 |

## Market configuration placeholders (legal review required)

Seed values live in [packages/domain/src/countries.ts](../packages/domain/src/countries.ts) and the `country_policies` table: minimum account age, minimum competition age, random-draw permission (disabled everywhere by default), purchase-linked entry (disabled by default), broadcast availability. Competition mechanics, prize tax treatment, sweepstakes/lottery rules, data-protection obligations (GDPR/UK GDPR, CCPA/CPRA, PDPL, DPDP, LGPD, etc.), advertising disclosure and seller responsibilities must be confirmed per country before launch.
