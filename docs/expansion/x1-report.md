# Expansion X1 — foundations: milestone report

Date: 30 November 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md).

## Completed

| Item | Status | Where |
|---|---|---|
| Feature flags (off / staff / percentage / on, per country) | Complete and tested | `lib/flags.ts`, `/admin/flags` |
| Support & Dispute Center (#24) | Complete and tested | `modules/support.ts`, `/support`, Studio → Support cases, `/admin/support` |
| Business Verification Levels (#22) | Complete and tested (manual review) | `modules/verification.ts`, Studio → Verification, `/admin/verification`, public profile |
| Product & Service Catalog (#8) | Complete and tested | Catalog routes, product editor, product page |
| Global Language System (#23) | Partial | `lib/i18n`, settings, language picker, translate toggle |
| Ledger foundation | Implemented, needs a consumer | `lib/ledger.ts` |
| Playwright end-to-end tests | Complete (local); CI job pending its first run | `apps/web/e2e` |

### What people can do now

- **Customers:**
  - open a support case from Help & support or from a product's "Report a problem";
  - attach photos;
  - see the response deadline, reply, escalate to VYBE after the business's window, reopen within 14 days, and close.
- **Businesses:**
  - answer their own cases (Studio → Support cases);
  - request each verification level;
  - confirm a contact code;
  - list services with a duration and location, which customers book by message;
  - set pickup and shipping options and tags.
- **Staff:**
  - work a support queue (queue, escalated, overdue, mine, resolved);
  - assign, add internal notes and resolve;
  - review and revoke verification checks, including the documents;
  - change feature flags (admins only).
- **Everyone:**
  - switch the interface to Arabic or Urdu (right-to-left) and choose a time zone;
  - "See translation" on captions and descriptions. This uses a labelled mock in development and is unavailable in production.

## Files and modules

- **Domain:** `packages/domain/src/foundations.ts` (flags, locales, support state machine, verification levels, ledger names) and the service rules in `catalog.ts`.
- **Database:**
  - `packages/db/src/schema.ts`;
  - `migrations/0007_x1_foundations.sql`;
  - `seed-x1.ts` (demo verification levels, a service, 2 support cases).
- **API:**
  - libraries: `lib/flags.ts`, `lib/ledger.ts`, `translation/provider.ts`;
  - modules: `foundations.ts`, `support.ts`, `verification.ts`;
  - changed: catalog, media access rules, businesses (public verifications), trust (legacy verification routes removed), config, services, server tick.
- **Web:**
  - `lib/i18n/*` and `components/i18n/*`;
  - support components and pages;
  - verification pages;
  - admin flags;
  - product editor and service panel;
  - the root layout (`lang` and `dir`);
  - navigation and sidebar strings.
- **Right-to-left:** 186 physical left/right classes in 52 files were converted to logical start/end classes.

## Database changes

Migration `0007_x1_foundations` is additive: 7 new tables and 7 nullable or defaulted columns, with nothing dropped or renamed. Businesses that were already verified become a registration-level check labelled `legacy_manual_review`. Rollback: [rollback-0007.sql](rollback-0007.sql). Details: [data-model.md](../data-model.md).

## APIs

See [api.md](../api.md) → "Implemented (Expansion X1)". The three old verification endpoints were removed (only the web app used them) and replaced by the level endpoints.

## Tests

| Suite | Result |
|---|---|
| Domain (Vitest) | 107 passed (16 new) |
| API (Vitest, PGlite) | 181 passed (25 new in `x1.test.ts`) |
| Typecheck (all packages) | Clean |
| End-to-end (Playwright, Edge, production build) | 7 passed |
| Accessibility (axe, WCAG 2.1 AA) | 0 violations on 11 new or changed pages, including Arabic right-to-left |

**Not run here:**

- **API tests on real Postgres:** CI's `postgres` job will run them on the next push.
- **The new e2e CI job:** it hasn't run yet.

## Known issues and limits

- **Partial translation.** Most pages are still English; only the shell, settings, Support Center and verification are translated. Category names and API messages are English. Arabic and Urdu strings are drafts that need professional review. Numbers use Western digits.
- **"See translation"** appears only when the interface language isn't English, because content language isn't detected yet.
- **Two dispute systems.** Prize-delivery disputes (`/me/rewards`) and appeals (`/me/appeals`) are still separate flows. A support case can link to a prize, but the flows aren't merged. Merging is planned with the Prize Vault (X4).
- **Ads gate.** Advertising still needs only the registered-business check. The "cleared for campaigns & prizes" level isn't required by anything yet; the Smart Campaign Builder (X5) will decide.
- **No automatic expiry for support cases.** Overdue cases show in the staff "Overdue" view.
- **Ledger.** Unit-tested, but no feature posts to it yet (Loyalty in X2 is the first).

## External services still needed

| Service | Needed for | Status |
|---|---|---|
| Translation provider (DeepL or Google Cloud Translation) | Real "See translation" | Adapter ready; `TRANSLATION_PROVIDER` |
| KYB vendor (Persona, Onfido or Stripe Identity) | Automated identity and registration checks | Manual review meanwhile |
| SMS provider | Phone verification | Not started |
| Professional translators | Arabic and Urdu interface | Drafts in `lib/i18n/messages.ts` |

## Security

- **Server-side rules.** Every rule is enforced in the API:
  - case parties: anyone else gets 404;
  - state transitions, with optimistic concurrency;
  - evidence ownership;
  - verification prerequisites;
  - reviewers can't review their own business.
- **Private files.** Evidence and verification documents are only served to the case's parties, the business team and staff.
- **Contact codes.** HMAC-hashed, 30 minutes, 5 attempts.
- **Rate limits.** 5 cases per hour; 10 verification requests per hour.
- **Audit log.** Flag changes, staff case actions, internal notes, verification decisions and revocations.
- **Translations.** They never replace the original, are always labelled, and the mock is refused in production.

## Remaining work and next milestone

**X2 — Business tools:**

- CRM contacts, notes and follow-ups on the inbox;
- Appointments and booking (turns services into bookable slots; no deposits until payments are connected);
- Loyalty (the first ledger user);
- Business Growth Score;
- Business Passport.

It needs one decision: whether customer reviews appear on the Passport.
