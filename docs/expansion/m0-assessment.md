# Expansion M0 — repository assessment and plan

Date: 30 November 2026. Scope: the 25 approved additions in the *Additional Features* briefs, combined with the original Product Blueprint and Development Brief. **AI Video Studio is excluded.**

To avoid confusion with the eight original milestones (M1–M8, all complete), the expansion milestones are named **X0–X6**. X0 is this document.

## 1. Documents reviewed

| Document | Status |
|---|---|
| VYBE Business Product Blueprint | Read. This is the original foundation. |
| VYBE Business Claude Development Brief | Read. The "(1)" copy is byte-for-byte identical to the one used for M1–M8. |
| Additional Features — Business Brief | Read: the 25 additions, how they help, the suggested phases and open decisions. |
| Additional Features — Claude Brief | Read: build requirements, suggested entities, critical technical points and definition of done. |

Two differences between the documents matter for planning:

- **Milestone order.** The Claude brief puts the support/dispute case model in its first milestone. Your instructions put Support in the last one. I recommend the Claude brief's order: bookings, loyalty, creator deliverables, affiliate commissions and prizes all need one dispute path. Building it last would mean retrofitting five features.
- **Approval status.** The briefs call the additions "proposals", while your instructions say all 25 are approved. I'm treating your instructions as the product owner's approval.

## 2. Current architecture

| Layer | What's there |
|---|---|
| Monorepo | pnpm workspaces: `apps/web`, `packages/domain`, `packages/db`, `services/api`. `apps/mobile` (Expo) sits outside the workspace. |
| Web | Next.js 16 (App Router, React 19, Tailwind v4). Three surfaces: consumer, `/studio/[businessId]` and `/admin`. A same-origin proxy forwards `/api` to the API. |
| API | Fastify 5, zod validation and OpenAPI. about 30 route modules. Business-scoped role permissions (`lib/guards.ts`), and a country × feature policy engine with age rules (`lib/policy.ts`). |
| Data | PostgreSQL via Drizzle. There are 69 tables and 7 SQL migrations; changes so far have been additive. PGlite is used in development and tests, real Postgres in CI and production. |
| Jobs | A Postgres job queue (ADR 0002) runs notifications, delivery, overdue escalation, ad settlement and claim expiry. |
| Auth | Email and password (scrypt), opaque hashed sessions, TOTP two-step verification, step-up for sensitive actions, staff MFA. |
| Trust | Reports, moderation queue, enforcement with strikes, appeals, manual business verification, audit log, encrypted winner data. |
| Ops | Request IDs, readiness check, Prometheus metrics, CI (with a Postgres job and Docker builds), staging compose file and runbook. |
| Tests | 91 domain and 156 API tests. Web pages have no automated end-to-end tests yet; they were checked in the browser and with axe. |
| Integrations | All mocked or adapters: email, live video, moderation, carrier tracking and media. There is **no** payment, payout, KYB, SMS, translation, geocoding or calendar provider. |

## 3. Original platform features that exist

Video feed (For You, Following, Trending, Local, Deals, Competitions, Live), upload and publish, likes, comments, saves, shares, follows, search · business profiles and teams with six roles · product catalog with variants, images, sale prices and video product tags · Studio analytics · competition engine (5 formats, 3 judging methods, versioned rules, eligibility checker, prize assurance gate, guaranteed participant reward, liability ledger) · prize fulfilment state machine, claims, evidence, disputes, Winners Center · notifications and preferences, customer inbox, broadcasts with consent · moderation, appeals, policy engine, MFA · stories · live (mock video) · ads v1 · billing statements · mobile scaffold.

## 4. The 25 additions against the code

Legend: **Exists** (small polish only), **Partial** (reuse and extend), **New** (build). **Blocked** marks parts that need an external provider or decision.

| # | Feature | Status | What exists today | What's missing |
|---|---|---|---|---|
| 1 | AI-powered personalized feed | Partial | For You ranks by follows, declared interests, country and engagement (`rankScore`), with policy filtering and ad caps. | "Why am I seeing this", tune/reset, "not interested", product-interest and dwell signals (no watch-time-only optimisation), diversity, a ranking explanation model. No sensitive-trait inference. |
| 2 | Video-to-product discovery | Partial | Video product tags (same business only), product cards with seller, variants, price, sale, ships-to, external checkout, product views. | Service items, "similar offerings", contact route from the card into the inbox, creator tagging of other businesses' products (needs affiliate), affiliate/ad disclosure labels, tag moderation queue. |
| 3 | Live Trend Radar | New | Trending tab, hashtags, view dedupe, daily metrics tables. | Trend snapshots per country, category and time window; signal explanations; manipulation filter; small-group privacy thresholds; links to videos, businesses and competitions. **City/region needs location data (#17).** |
| 4 | Business Growth Score | New | The inputs exist: profile fields, posting history, engagement, inbox first-response times, fulfilment metrics, enforcement and verification. | Score snapshots, factor breakdown, improvement actions, history. Ads must not affect it. Never presented as revenue. |
| 5 | Business CRM and Customer Inbox | Partial | Business inbox with status, assignment, labels, saved replies, escalation, blocking, response time and spam limits. | Contact/lead records, internal notes, follow-up reminders, lead source, consent and retention settings, export and delete per contact. |
| 6 | Loyalty and Rewards | New | Participant rewards and vouchers exist for competitions only. | Programs (points, stamps, tiers, coupons, birthday), a points ledger, staff-issued earning via code or QR, redemption with idempotency, expiry, terms. **Purchases aren't tracked, so earning needs a decision (§8).** |
| 7 | Appointments and Booking | New | — | Services, staff, availability rules, time zones, atomic slot booking (no double booking), cancellation and reschedule rules, reminders, ICS files. **Deposits are blocked by payments; calendar sync needs Google/Microsoft OAuth.** |
| 8 | Product and Service Catalog | Partial | Products with variants, prices, currency, images, shipping/returns text, moderation status. | Service type (duration, staff, location, bookable), stock or availability per variant, pickup options, tags, multi-currency display. |
| 9 | VYBE Global Champions | Partial | Winners Center with consent-aware winner publication. | Hall of fame across competitions; award records with category, region, criteria and verified status; recognised businesses and products; corrections and appeals. |
| 10 | Expanded Competition Formats | Partial | Five formats; jury rubric, engagement and random-draw judging; published rules versions; policy gate on random draws. | Public voting (anti-fraud, verified voters, caps), multi-judge expert panels with conflict declarations, objective performance challenges, hybrid weighting, published tie-break rules, disqualification flow. |
| 11 | Prize Vault | Exists | `/me/rewards`: prizes and rewards, claims, encrypted codes, delivery status, deadlines, disputes. | Issuer contact, terms history, a link to the Support Center. Rename and polish; **no second system.** |
| 12 | Challenge Chains | New | Competition entries and video lineage hooks. | Response/duet lineage, opt-in invitations with limits, attribution, a clear "counts for prizes / doesn't count" flag, moderation. |
| 13 | Achievements and Reputation | New | Verification badge only. | Achievement definitions with published criteria, evidence-backed awards, expiry and revocation, appeals. Kept separate from paid promotion. |
| 14 | Business Communities | New | Reporting, moderation and policy engine to reuse. | Groups, membership, posts and replies, rules, moderator roles, discovery, anti-spam. |
| 15 | Live Shopping and Broadcasts | Partial | Live events with a pinned product, moderated chat, timeouts, emergency stop, 18+ and country gates. Video is a mock. | Multiple pins with price/availability disclosure, stream health, captions, replays, broadcast types. **Real video needs a provider (Mux/IVS).** |
| 16 | Creator Collaboration | New | Users can post. Business teams exist. | Creator profiles (opt-in), campaign invitations, briefs, deliverables state machine, approvals, usage-rights grants, disclosure, cancellation, disputes. |
| 17 | Local Discovery | Partial | Local tab by country. | Business locations (address, coarse coordinates), an area chosen by the user, distance filters, events and offers nearby, privacy thresholds. **Geocoding needs a provider or a curated city list.** |
| 18 | Smart Campaign Builder | Partial | Ads v1: one video, countries, adults, budget, fixed CPM, review, pacing, stats, ad library. | Goal-based wizard, schedule, formats, audience interests, conversion objective, labelled estimates, preview, explicit launch confirmation. **Conversion objectives need tracking (§8).** |
| 19 | Creator Affiliate Marketplace | New | — | Offers, applications, tracked links and codes, attribution windows, commission ledger, return adjustments, fraud checks, disclosures. **Blocked: checkout is on merchant sites, so attribution needs merchant postbacks or native checkout.** |
| 20 | Creator Earnings Center | New | Reward liability ledger, for competitions only. | An earnings ledger split into campaign fees, commissions, rewards and prizes; pending and available balances; holds; history. **Payout setup and tax documents need a payout provider.** |
| 21 | Brand-Creator Marketplace | New | — | Sponsorship briefs, creator discovery with opted-in metrics, proposals, terms, deliverables (shared with #16), review, payments (**blocked**), disputes. |
| 22 | Business Verification Levels | Partial | A single manual "verified" status with a staff queue and notes. | Named tiers (contact, identity, registration, campaign/prize), evidence, expiry, re-verification, appeals, badges that say exactly what was checked. **Automated identity and registration checks need a KYB vendor; until then, labelled manual review.** |
| 23 | Global Language System | New | English UI with locale-aware number and date formatting in places. | i18n message catalogs, locale preference, RTL layouts, currency and time-zone display, translation records that keep the original text and label machine translations, correction reports. **Machine translation needs a provider.** |
| 24 | Support and Dispute Center | Partial | Separate paths: fulfilment disputes, appeals, reports. | One case model with case IDs, categories, evidence, response windows, escalation and resolution, linked to existing disputes and appeals. Clear platform vs business responsibility. |
| 25 | Business Passport | Partial | Public profile `/b/[slug]` with videos, products, competitions, stories, verification badge, follow. | Section visibility controls, awards and achievements, growth milestones, loyalty entry point, campaign showcase, correction and closure requests. **"Reviews" don't exist: decision needed (§8).** |

Totals: 1 exists, 13 partial, 11 new. Partial work reuses existing tables and routes.

## 5. Architectural changes required

1. **Feature flags.** Extend the country policy engine with platform-wide flags (on/off, staff-only, percentage rollout), so each addition ships dark and turns on per market.
2. **Shared money and points ledgers.** Append-only ledgers with idempotency keys, separated by kind (loyalty points, creator earnings, commissions, payouts). Every balance is derived from entries. A reconciliation job runs alongside. The existing reward liability ledger stays as is.
3. **Support case model.** One `support_cases` table with typed links to the existing fulfilment disputes and appeals, so nothing is migrated destructively.
4. **Creator identity.** An opt-in creator profile for users (portfolio, categories, opted-in audience metrics), separate from business teams.
5. **Location model.** Business locations and a user-chosen area, stored coarsely (city or rounded coordinates). A precise location is never stored for viewers.
6. **Localization.** A message catalog for the web UI, locale and direction on `<html>`, logical CSS (start/end instead of left/right) for RTL, and a translation table holding source text, language, machine flag and corrections. This touches every page, so the retrofit has to start early.
7. **Booking engine.** Slot computation in the business's time zone, with booking enforced by a database exclusion constraint so double booking is impossible even under concurrency.
8. **Aggregation jobs.** Trend snapshots, Growth Score snapshots and reputation evaluation run as scheduled jobs on the existing queue, writing explainable snapshot rows.
9. **Provider adapters** with sandbox modes: payments/payouts, translation, geocoding, calendar, SMS, KYB and live video. Each is clearly labelled as a mock until configured.
10. **End-to-end tests.** Add Playwright for the critical journeys, because the number of pages roughly doubles.

## 6. Risks

| Area | Risk | Mitigation |
|---|---|---|
| Scope | 25 features is several months of work for a team. Doing all of it shallowly would break the "no fake functionality" rule. | Ship each milestone behind flags; anything blocked is labelled as not available, never faked. |
| Money and legal | Affiliate commissions, creator payouts, booking deposits, loyalty programs, public voting and sweepstakes have country-specific rules (consumer, tax, gaming, KYC/AML). | No money moves without a regulated provider. Ledgers show "pending, not paid". Legal review per launch country is listed in each feature's docs. |
| Attribution | Purchases happen on merchant sites, so commissions and campaign conversions can't be verified by VYBE alone. | Coupon codes plus a signed merchant postback API; native checkout is a later decision. |
| Manipulation | Public voting, trends, reputation and Growth Score invite fake engagement. | Verified-account voting with caps, velocity and cluster checks, dedupe, staff review before awards, and scores that ads can't buy. |
| Privacy | CRM contacts, location and audience metrics are personal data. | Least-privilege roles, retention settings, export and delete, coarse location only, small-group thresholds (no counts under 10). |
| Moderation load | Communities, challenge chains and translations add new user-generated surfaces. | Reuse the reports and enforcement pipeline. Automated moderation stays a labelled mock until a provider is chosen. |
| Platform | The API runs jobs in-process, and dev uses PGlite. | Fine for staging. A separate worker process and real Postgres for load tests come in X6. |
| UI retrofit | Hard-coded English across 57 pages. | Extract strings feature by feature, starting in X1 with shared components. |

## 7. Proposed milestones

The order differs slightly from your outline where dependencies require it. Each milestone ends with a report and waits for your approval.

| Milestone | Contents | Why this order |
|---|---|---|
| **X1 — Foundations** | Feature flags; localization infrastructure (catalogs, locale preference, RTL, translation records, mock translator); support case model and Support Center v1; verification levels; catalog services and availability; ledger foundation; Playwright setup. | Everything later needs flags, i18n, cases, tiers and ledgers. |
| **X2 — Business tools** | CRM contacts, notes and follow-ups on the existing inbox; Appointments and Booking (no deposits); Loyalty (staff-issued earning, redemption); Business Growth Score; Business Passport (sections, visibility, corrections). | Uses the X1 catalog services, cases and ledger. |
| **X3 — Discovery and creators** | Personalized feed controls and reasons; video-to-product upgrades; Trend Radar; Local Discovery (curated city list); creator profiles; Creator Collaboration; Brand-Creator Marketplace; Affiliate Marketplace with codes and postbacks; Earnings Center (ledger only until a payout provider exists). | Creator features share the deliverables and ledger models. Discovery needs X1 locations and i18n. |
| **X4 — Competitions and community** | Expanded formats (public voting, panels, hybrid, objective); Challenge Chains; Achievements and Reputation; Global Champions; Prize Vault polish; Business Communities. | Reuses the competition engine and fulfilment. Achievements feed the Passport. |
| **X5 — Commerce, ads and live** | Smart Campaign Builder on Ads v1 (goals, schedule, estimates, conversion objectives via postbacks); live shopping upgrades (multiple pins, disclosures, health, replay, captions); conversion analytics. | Needs X3 attribution and X1 catalog. |
| **X6 — Launch readiness** | Cross-feature integration, security and privacy review, load and abuse tests, end-to-end and mobile/desktop checks, accessibility, deployment and rollback docs, production readiness report. | Final hardening. |

## 8. Decisions that need your approval

1. **Payments and payouts provider.** Recommended: Stripe Connect. Without one, deposits, creator payouts, commissions and ad charging remain "calculated, not paid".
2. **Launch languages.** Recommended: English and Arabic (RTL), plus Urdu or Hindi, matching the seeded markets (UAE, Pakistan, India, UK). Also choose a machine translation provider (DeepL or Google), or none at first (labelled "translation unavailable").
3. **Who can be a creator.** Any adult user opting in, or vetted creators only.
4. **Customer reviews** for the Passport. They don't exist yet. Options: reviews limited to people with a verified interaction (completed booking or redeemed loyalty), or no reviews.
5. **Affiliate attribution.** Codes plus a merchant postback API (recommended), or build native checkout (much larger).
6. **How customers earn loyalty points.** Staff-issued via code or QR in Studio, plus completed bookings (recommended), since purchases aren't tracked.
7. **Location.** A curated city list now (recommended), or a geocoding provider (Mapbox or Google) for addresses and "near me".
8. **Public voting in competitions.** Allowed with verified-account voting, caps and staff review, ideally in hybrid with jury weighting (recommended), or not at all.
9. **Verification tiers.** Contact (email now, phone needs an SMS provider), and identity and registration by manual document review until a KYB vendor (Persona, Onfido, Stripe Identity) is chosen.
10. **Live video provider** (Mux, Amazon IVS or Cloudflare Stream), or keep the labelled mock.
11. **Start X1** as described.

Living checklist: [checklist.md](checklist.md).
