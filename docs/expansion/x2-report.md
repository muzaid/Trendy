# Expansion X2 — business tools: milestone report

Date: 30 November 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md).

Decision applied (approved defaults): reviews come only from verified interactions, meaning a completed booking or a used loyalty reward.

## Completed

| # | Feature | Status |
|---|---|---|
| 7 | Appointments & booking | Complete and tested (one calendar per business; see limits) |
| 5 | Business CRM & customer inbox | Complete and tested |
| 6 | Loyalty & rewards | Complete and tested |
| 4 | Business Growth Score | Complete and tested |
| 25 | Business Passport (+ verified reviews) | Complete and tested |

### What people can do now

- **Businesses (Studio):**
  - set opening hours, time zone and closed dates;
  - make services bookable with notice, window, buffer, change window and auto-confirm;
  - confirm or decline requests, mark visits completed or missed;
  - see every customer and lead with their activity, add notes, labels, stages and follow-ups (reminders when due), export or erase a record;
  - run a loyalty program with tiers, rewards, birthday points and terms; give points at the counter by member code; accept single-use reward codes;
  - see an explained Growth Score with next steps;
  - choose which Passport sections are public, and reply to reviews.
- **Customers:**
  - book a time on a service page, in the business's time zone with their own time shown too;
  - reschedule or cancel inside the rules, and add bookings to a calendar (.ics);
  - join loyalty programs, see balances, tiers and history, redeem rewards;
  - review a completed booking or a used reward;
  - report reviews.
- **Staff:** reviews are a moderation target. Flagged reviews are held with a case, removed ones are hidden, and appeals restore them.

## Files and modules

- **Domain:** `packages/domain/src/business-tools.ts`. It holds the time-zone maths, slot computation, booking state machine, CRM, loyalty, Growth Score, review and Passport rules. Reviews were also added as a moderation and report target in `trust.ts` and `content.ts`, and the booking/loyalty notification categories in `messaging.ts`.
- **Database:**
  - `schema.ts` (12 new tables, 8 new columns);
  - `migrations/0008_x2_business_tools.sql` (additive; sets a default time zone per country);
  - `seed-x2.ts`, plus `seed.ts` (business time zones).
- **API:**
  - new modules: `bookings.ts`, `crm.ts`, `loyalty.ts`, `passport.ts` (Growth Score, Passport, reviews);
  - changed: trust service (review target), catalog DTO (booking settings), businesses (default time zone), `app.ts`, and `server.ts`, where scheduled jobs now run independently so one failure doesn't stop the rest.
- **Web:**
  - Studio pages: `bookings`, `customers` (+ detail), `loyalty`, `growth`, `passport`;
  - customer pages: `/me/bookings` (+ detail), `/me/loyalty`;
  - business profile: About (Passport sections, loyalty card) and a Reviews tab;
  - components: booking picker, review form, loyalty card, Passport sections;
  - sidebar entries (en/ar/ur).
- **E2E:** `apps/web/e2e/x2.spec.ts`.

## Database changes

Migration `0008_x2_business_tools` is additive. Rollback is in [rollback-0008.sql](rollback-0008.sql) and details in [data-model.md](../data-model.md). Loyalty points use the X1 ledger, so no new money tables were needed.

## APIs

See [api.md](../api.md) → "Implemented (Expansion X2)".

## Tests

| Suite | Result |
|---|---|
| Domain | 120 passed (13 new: time zones including DST, slots, booking rules, tiers, Growth Score, Passport) |
| API | 202 passed (21 new in `x2.test.ts`) |
| End-to-end (Playwright, production build) | 10 passed |
| Accessibility (axe) | 0 violations on 11 new or changed pages, after 2 fixes |
| Typecheck | Clean |

Notable API tests:
- two simultaneous bookings for the same time, where exactly one succeeds;
- idempotent booking, points issuing and redemption;
- daily and per-issue limits;
- tier-gated rewards;
- birthday points once a year;
- ad spend that doesn't move the Growth Score;
- reviews only from your own completed interactions, once each;
- rejected review text refused, flagged text held for moderation;
- CRM erase.

## Known limits

- **Bookings:**
  - one calendar per business: no per-staff schedules or multiple rooms yet;
  - no deposits or no-show fees (no payment provider);
  - calendar sync is a .ics download, not two-way.
- **Loyalty:** points-based with rewards. "Stamps" and coupon campaigns are expressed as rewards; there's no separate stamp card. Legal review per country is needed before launch.
- **CRM:** erasure is manual (per request). An automatic retention period (e.g. delete inactive leads after N months) isn't built.
- **Growth Score:** "campaign outcomes" uses prize delivery only. Ad conversion results come with the Smart Campaign Builder (X5).
- **Language:** the new Studio and customer pages are English. Only the sidebar entries are translated.
- **Local testing:** the API's login limit (10 a minute) can make back-to-back local e2e runs flaky. The e2e server now raises it for tests only.

## External services still needed

- **Payment provider:** booking deposits and no-show fees.
- **Google/Microsoft OAuth:** two-way calendar sync.
- **Plus everything listed for X1:** translation, KYB, SMS.

## Security and privacy

- **Server-side rules:** every rule is enforced in the API, through role permissions per business plus the booking and support state machines.
- **Bookings:**
  - slots are re-validated under a lock at booking time;
  - optimistic checks stop two staff acting on the same booking at once.
- **Loyalty:**
  - points live in the append-only, idempotent ledger;
  - staff can't give themselves points, and team members can't join their own program;
  - every issue and code use is audited.
- **CRM privacy:**
  - customers' VYBE email and phone are never shown to businesses;
  - manual leads need the business to confirm consent;
  - export and erase are owner/admin only and audited.
- **Reviews:**
  - tied to a real interaction, one each, moderated and reportable;
  - businesses can reply but not delete.

## Next milestone

**X3 — Discovery and creators:**
- personalized feed controls and "why am I seeing this";
- video-to-product upgrades;
- Live Trend Radar;
- Local Discovery (curated city list);
- creator profiles and collaboration;
- Brand-Creator Marketplace;
- Affiliate Marketplace (codes + merchant postbacks);
- Earnings Center (ledger only until a payout provider exists).
