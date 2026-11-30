# Expansion X3 — discovery & creators: milestone report

Date: 1 December 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md).

Approved defaults applied:
- any adult can opt in as a creator;
- affiliate attribution uses codes plus signed merchant postbacks;
- local discovery uses a curated city list;
- earnings are recorded in the ledger, with payouts blocked until a provider is connected.

## Completed

| # | Feature | Status |
|---|---|---|
| 1 | AI-powered personalized feed | Complete and tested |
| 2 | Video-to-product discovery | Complete and tested |
| 3 | Live Trend Radar | Complete and tested |
| 17 | Local Discovery | Complete and tested |
| 16 | Creator Collaboration | Complete and tested |
| 21 | Brand-Creator Marketplace | Complete and tested (payments blocked) |
| 19 | Creator Affiliate Marketplace | Complete and tested (each business must integrate its checkout) |
| 20 | Creator Earnings Center | Implemented; payouts blocked |

### What people can do now

- **Viewers:**
  - see why each For You video is shown;
  - hide videos or see less of a business or topic, and review or reset this in Your feed;
  - explore rising topics with explanations, and browse businesses and offers near a chosen city;
  - see comparable products from other businesses;
  - see an "Affiliate link" notice when they arrive through a creator's link.
- **Creators:**
  - set up a profile and portfolio, and choose whether to share audience stats;
  - apply to briefs;
  - accept collaborations, submit work (disclosed as a paid partnership), and get feedback;
  - get affiliate codes and copyable links;
  - see earnings by category and status.
- **Businesses:**
  - publish briefs, shortlist, decline or offer, or invite creators directly;
  - review deliverables;
  - publish affiliate offers and approve creators;
  - create the postback signing secret and follow integration instructions;
  - see clicks, sales and amounts owed;
  - set their city for local discovery.

## Files and modules

- **Domain:** `discovery-creators.ts` contains:
  - feed reasons and diversity;
  - cities and distance;
  - the trend computation with thresholds;
  - creator, brief, collaboration and affiliate schemas, plus the collaboration state machine;
  - commission maths and earnings categories.

  `content.ts` gains the ranking signals (recent likes/saves boost, "show less" demotion). `foundations.ts` gains new flags and the collaboration support link.
- **Database:**
  - `schema.ts` (10 new tables, 1 column);
  - `migrations/0009_x3_discovery_creators.sql`;
  - `seed-x3.ts`.
- **API:**
  - new modules: `discovery.ts` (feed controls, similar, trends, local), `creators.ts` (profiles, briefs, applications, collaborations), `affiliates.ts` (offers, links, redirect, signed postback, release job, earnings);
  - changed: `feed.ts` (reasons, controls, diversity), catalog (affiliate code on checkout links), businesses (city), support (collaboration link), `server.ts` (affiliate release job).
- **Web:**
  - consumer pages: `/trends`, `/local`, `/creators` (+ profile), `/me/creator`, `/me/collaborations/[id]`, `/me/earnings`, `/me/settings/feed`, `/r/[code]`;
  - Studio pages: `creators`, `affiliates`;
  - components: the feed "About this video" sheet, collaboration view, affiliate notice, copy link;
  - changes to the Studio profile (city), Discover entry links and sidebar.
- **E2E:** `apps/web/e2e/x3.spec.ts`.

## Database changes

Migration `0009_x3_discovery_creators` is additive. Rollback is in [rollback-0009.sql](rollback-0009.sql). Creator earnings use the X1 ledger. Postback secrets are encrypted with the existing data key.

## Tests

| Suite | Result |
|---|---|
| Domain | 129 passed (9 new) |
| API | 220 passed (17 new in `x3.test.ts`, plus a regression test in `x2.test.ts`) |
| End-to-end (Playwright, production build) | 13 passed |
| Accessibility (axe) | 0 violations on 13 new pages |
| Typecheck | Clean |

Notable API tests:
- every For You item is explained;
- no source appears three times in a row;
- hide, list and reset of feed controls;
- trends respect the thresholds;
- local discovery's city rules;
- creators under 18 refused;
- briefs filtered by country;
- deliverables can't be approved without paid-partnership disclosure;
- the fee is recorded once on completion;
- team members can't be hired or earn commission;
- tracked redirects and checkout codes;
- postbacks: bad signature refused, idempotent per order, attribution window enforced;
- the commission hold releases to "available", and a refund reverses it;
- the signing secret is never returned again.

## Bugs found and fixed during the browser check

- **Two counts were always zero:** brief application counts, and accepted-entry counts on the Passport's past competitions. In a correlated subquery, Drizzle writes an outer column as a bare `"id"` when the outer query has no join, so Postgres matched it to the inner table's own `id`.
  - Fixed by qualifying the column names, with regression tests.
  - The Growth Score snapshot job had the same pattern but worked by luck; it's now qualified too.

## Known limits

- **Recommendations:** transparent scoring, not a learned model. Reasons are exact because the scoring is simple.
- **Trend Radar:** country level is the finest grain. City trends aren't offered, to protect small groups.
- **Local discovery:** a curated list of 21 cities. Businesses pick a city, not an address.
- **Affiliates:**
  - sales only count when the business's site sends the signed postback;
  - there are no ready-made Shopify/WooCommerce plugins;
  - the velocity rule (20 orders an hour per code) is a simple first check.
- **Earnings:**
  - no payouts, holds release automatically, no tax documents;
  - competition cash prizes aren't linked yet (Prize Vault, X4).
- **Language:** the new pages are English; the sidebar entries are translated.
- **Local testing:** the full e2e suite needs the API's login limit raised. The Playwright config does this when it starts the API itself.

## External services still needed

- **Payout provider (e.g. Stripe Connect):** creator payouts and tax forms.
- **Commerce plugins (optional):** automatic postbacks from Shopify and similar platforms.
- **Plus everything listed for X1 and X2:** translation, KYB, SMS, calendar OAuth, payments.

## Security and privacy

- **Postbacks:**
  - HMAC-SHA256 over the raw body with a per-business secret, compared in constant time;
  - the secret is stored encrypted, shown once, and rotation is audited.
- **Self-dealing:** a business's own team members can't join its affiliate offers or be hired as its creators.
- **Disclosure:**
  - deliverables must be marked as a paid partnership before they can be approved;
  - affiliate pages show a notice;
  - creators are told the disclosure rules.
- **Privacy:**
  - the viewer's precise location is never sent or stored;
  - feed reasons only use what the viewer did;
  - creators choose whether to share audience stats;
  - trend topics below 20 viewers, or 60% from one source, are withheld.

## Next milestone

**X4 — Competitions and community:**
- expanded competition formats (public voting with verified voters and caps, expert panels, hybrid scoring, objective challenges, tie rules);
- Challenge Chains;
- Achievements & Reputation;
- VYBE Global Champions;
- Prize Vault (merging prizes into the Support Center and Earnings);
- Business Communities.
