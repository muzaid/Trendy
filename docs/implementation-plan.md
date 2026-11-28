# VYBE BUSINESS — Architecture & Implementation Plan

> Status: **M1–M4 complete** · Source of truth: `VYBE_Business_Product_Blueprint.docx` and `VYBE_Business_Claude_Development_Brief.docx` (summarised in [product-blueprint.md](product-blueprint.md)).

## 0. Repository audit

`C:\AI\Trendy` was **empty** (no code, no git). Local toolchain: Node 26, pnpm 10, git. **No Docker, no PostgreSQL, no Python.**
Consequence: the project starts from scratch, and local development uses **PGlite** (real PostgreSQL compiled to WASM, in-process) so it runs with zero installs. Production and staging point `DATABASE_URL` at a real PostgreSQL server; the schema and migrations are identical for both.

## 1. Product understanding

VYBE BUSINESS is a discovery-first video social-commerce platform with three audiences:

| Audience | What they get |
|---|---|
| Consumers / creators | Vertical video feed (For You, Following, Local, Trending, Deals, Competitions, Live), search & similar discovery, follows, comments, saves, shopping, stories, live rooms, competitions, a rewards wallet, notifications, inbox. |
| Businesses (owner, admin, staff) | Business Studio: profile, content library & publishing, product catalog, campaigns, **competition builder**, judging, **prize fulfillment**, live events, audience segments & safeguarded broadcasts, inbox, analytics, team & roles, billing. |
| Platform (moderators, admins) | Moderation queues, business verification, competition & ad review, country policy engine, disputes/appeals, audit trail. |

**The differentiator is trust in competitions.** Ranked prizes (1st/2nd/3rd + extra awards) *and* a first-class **guaranteed participant reward** with exact criteria, caps and inventory. Every prize has a traceable lifecycle (proposed → evidence → reserved → awarded → claimed → shipped → delivered/redeemed → closed, plus dispute/expiry/alternate paths), backed by an append-only ledger. The public **Winners & Rewards Center** shows only consented winner data and fulfillment statuses derived from *evidence*, never from a business self-report alone. No platform-funded guarantee is promised unless one is funded and implemented.

## 2. Technology stack & architecture

| Layer | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces | Shared types, domain logic and UI across apps; one install. |
| Web app (consumer + Business Studio + Admin) | **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4** | Responsive web first (staged plan: web → Expo mobile app reusing `@vybe/domain` + API). Route groups keep consumer, studio and admin separated; admin can be split into its own app later. |
| API | **Fastify 5 + TypeScript + Zod**, REST under `/api/v1`, OpenAPI generated from Zod schemas | Fast, modular plugins per domain module, typed validation shared with the frontend. |
| Domain | `@vybe/domain` — pure TypeScript, no I/O | Competition engine, eligibility, state machines, liability maths, permissions, policy resolution. Unit-tested in isolation; runs identically server-side and (for previews only) client-side. Server is always authoritative. |
| Database | **PostgreSQL** via **Drizzle ORM** + SQL migrations; **PGlite** for local dev/tests | Relational core, JSONB only for flexible settings (rubric, attributes, audience filter). |
| Jobs | Queue abstraction (`JobQueue` interface). Dev: in-process. Prod: Redis + BullMQ (M5) | Notifications, reward issuance, overdue escalation, analytics roll-ups. |
| Media | `MediaProvider` adapter. Dev: local disk + HTML5 playback. Prod: object storage + CDN + transcoding (e.g. Mux / Cloudflare Stream) | Presigned upload sessions, renditions, thumbnails, captions. |
| Search | `SearchProvider` adapter. Dev: Postgres full-text + trigram. Prod: Meilisearch/OpenSearch, later vector similarity | Facets, geo, similar videos/products. |
| Realtime / live | `RealtimeProvider` + `LiveVideoProvider` adapters (M6+) | Chat, live signals, streaming vendor swappable. |
| Auth | First-party email+password (scrypt), opaque server-side sessions in httpOnly SameSite cookies, CSRF-safe same-origin proxy. Adapter seam for OIDC/managed identity; MFA/step-up for business payouts & admin (M6) | No third-party dependency needed to run; secure defaults. |
| Payments / payouts | `PaymentProvider` adapter (mock in dev, e.g. Stripe Connect later). Never store card/bank data | Seller-of-record decision still open. |
| Observability | Pino structured logs, `x-request-id`, readiness check and Prometheus metrics (M8). OpenTelemetry tracing and error tracking later | |

```
apps/web            Next.js — consumer, /studio, /admin route groups
services/api        Fastify — modules: auth, users, businesses, (feed, media, catalog, competitions, fulfillment, …)
packages/domain     pure business rules (+ tests)
packages/db         Drizzle schema, migrations, client factory (pg | pglite), seed
packages/config     shared tsconfig + env schema
docs/               plan, ADRs, data model, API, security & compliance
```

The browser only talks to the Next.js origin; Next rewrites `/api/*` to the API service, so session cookies are first-party and `SameSite=Lax` blocks cross-site form posts.

## 3. Database structure (summary — full ERD in [data-model.md](data-model.md))

UUID PKs, `created_at/updated_at`, FKs, lifecycle `status` columns instead of hard deletes, money as `*_minor` integer + ISO currency.

- **Identity:** `users`, `user_profiles`, `sessions`, `user_interests`
- **Tenancy:** `businesses`, `business_members` (role + permission overrides), `categories`
- **Policy:** `countries`, `regions`, `country_policies` (feature_key, enabled, age_rule, policy_version, effective_at)
- **Content & social:** `media_assets`, `videos`, `video_metrics_daily`, `follows`, `likes`, `saves`, `comments`, `stories`
- **Catalog:** `products`, `product_variants`, `video_products`
- **Competitions:** `campaigns`, `competition_rules` (versioned), `competition_prizes`, `participant_rewards`, `competition_entries` (eligibility snapshot), `competition_scores`, `competition_results`
- **Prize assurance & fulfillment:** `prize_reservations`, `prize_fulfillment`, `fulfillment_events` (append-only), `reward_claims`, `reward_liability_ledger`, `winner_publications`, `business_fulfillment_metrics`
- **Messaging:** `conversations`, `messages`, `broadcasts`, `broadcast_deliveries`, `notification_events`, `notification_preferences`, `marketing_consents`
- **Ads:** `ad_campaigns`, `ad_creatives`
- **Trust:** `moderation_cases`, `appeals`, `audit_logs` (append-only)

## 4. Frontend structure

```
app/
  (marketing)/            landing, about the trust model
  (auth)/                 sign-up (country + DOB age gate + consents), log-in
  (consumer)/             feed, discover, competitions, winners, business/[slug], product/[id], inbox, me
  studio/                 Business Studio (sidebar shell): overview, content, products, campaigns,
                          competitions/new (wizard), fulfillment, audience, inbox, analytics, team, settings
  admin/                  moderation, verification, competition review, policy, disputes, audit
components/ui/            design-system primitives (Button, Input, Card, Badge, StatusBadge, EmptyState, Skeleton, Toast, Modal…)
components/brand/         original VYBE logo mark
lib/                      API client, session helpers, formatting (currency/date)
```

## 5. Backend modules & API

Modules follow the brief (§3) and each owns its routes, service, and authorization checks. Conventions: `/api/v1`, Zod validation, error envelope `{ error: { code, message, details?, requestId } }`, cursor pagination `{ data, nextCursor }`, rate limits on auth/upload/comment/message/broadcast/entry/reward routes, audit events on every privileged mutation. Full route list in [api.md](api.md).

## 6. Screen & navigation plan

- **Consumer (mobile-first, bottom nav):** Home · Discover · Create · Inbox · Profile. Feed tabs: For You / Following / Local / Trending / Deals / Competitions / Live. Secondary: business profile (Videos, Products, Stories, Competitions, Live, Offers, About), product detail, story viewer, live room, competition hub → detail/rules → eligibility check → entry composer → entry status → results → reward wallet/claim, Winners Center (worldwide/country/region/category/period).
- **Business Studio (desktop/tablet first, sidebar):** Overview · Content · Products · Campaigns · Competitions · Fulfillment · Live · Audience & Broadcasts · Inbox · Analytics · Team · Billing · Settings.
- **Admin:** Overview · Verification · Reports · Competition review · Ad review · Fulfillment disputes · Policy configuration · Appeals · Audit trail.

## 7. Design system & visual direction

Original identity — **"Ink & Volt"**: deep ink/navy foundations, a single electric **Volt** accent (`#C8FF3C`) for primary actions and live energy, a warm **Gold** reserved for prizes and winners (so reward UI is instantly recognisable), clean white surfaces in the Studio. Display type **Bricolage Grotesque** (characterful, not the TikTok look), UI type **Inter**. 4-pt spacing scale, 12/16/24 radii, soft layered shadows, 150–300 ms motion with `prefers-reduced-motion` respected. Tokens live in CSS variables (`apps/web/app/tokens.css`) and drive Tailwind. Every component ships loading / empty / error / disabled / permission-denied states. WCAG AA contrast is checked for text on ink and on Volt.

## 8. Milestones

| # | Scope | Done when |
|---|---|---|
| **M0** | Repo audit, decisions, architecture, design tokens, docs | This document + ADRs + tokens committed. |
| **M1** | Monorepo, DB + migrations + seed, auth (register/login/logout/me), age gate & country, profiles, businesses, members/roles, tenant isolation, audit log, design-system foundation, landing, auth screens, business onboarding, Studio shell | Auth tests and role/tenant tests pass; app runs with one command. |
| **M2 ✅** | Feed (tabs, policy filtering), media upload adapter (local + ffmpeg), video publish, likes/comments/saves/follows, search v1 | Feed + publish usable with seed content; all states. |
| **M3 ✅** | Public business profile, product catalog & variants, video-product tags, Studio content library & metrics | Business manages profile/content/products, sees metrics. |
| **M4 ✅** | **Competition engine**: wizard, versioned rules, eligibility checker, prizes, guaranteed reward, liability calc, prize assurance launch gate, entries, judging/scoring, results | Server-side validation + domain tests; full participant journey. |
| **M5 ✅** | **Prize fulfillment**: reservations, claims, fulfillment state machine, evidence adapter, receipt confirmation, disputes, overdue escalation, ledger; **Winners & Rewards Center** | Brief §16.5 tests pass. |
| **M6 ✅** | Notifications & preferences, inbox, broadcasts with consent/frequency/quiet hours, background jobs (Postgres queue — [ADR 0002](adr/0002-job-queue.md); Redis adapter later), email verification & password reset | Delivery logs, opt-outs, rate limits enforced. |
| **M7 ✅** | Moderation/admin, policy engine UI, appeals, MFA for admin/payouts, stories, live (adapter), ads v1 | Report → decision flow; policy gates enforced. |
| **M8 ✅** | Accessibility & performance pass, CI, observability, security review, staging deploy artifacts (not deployed), billing statements, Expo mobile app kickoff (scaffold) | CI defined; docs complete. |

The blueprint's M4/M5 (competitions & fulfillment) are scheduled immediately after the minimum content loop because they are the product's core; nothing in them is dropped.

## 9. External services (all behind adapters; mocks in dev, clearly labelled)

Video storage/transcoding/CDN · live streaming · push (APNs/FCM) · email · SMS/OTP · payments, payouts, tax · search · content moderation (image/video/text) · age assurance · business verification (KYB) · fraud/bot detection · carrier tracking · digital voucher issuance · analytics warehouse · maps/geocoding.

## 10. Security, privacy & compliance

Server-side authorization on every business-scoped resource (tenant check by `business_id` + role permission), IDOR tests, scrypt password hashing, opaque hashed session tokens, httpOnly/SameSite cookies, rate limiting, Zod validation and output encoding, upload type/size validation, secrets only via env, audit logs for privileged actions, data minimisation for winner fulfillment data, consent records, deletion/export workflows (M7), MFA for payouts/admin. **No compliance certification is claimed**; [security-and-compliance.md](security-and-compliance.md) holds the checklist and per-market placeholders. Competition mechanics, purchase-linked entries, random draws, prizes, tax and age rules require legal review per launch country; the policy engine supports regional disabling.

## 11. Open decisions (safe defaults assumed — change any time)

| Decision | Assumed default |
|---|---|
| Launch countries / languages / currencies | Seed: US, GB, AE, PK, DE, IN, BR; English UI; multi-currency stored, displayed in campaign currency. |
| Native vs web | Responsive web first; Expo app in M8 reusing API + domain. |
| Video vendor, live vendor, moderation vendor | Undecided — adapters + local mocks. |
| Checkout | Merchant checkout links in MVP (no platform payments); native checkout is Release 2. |
| Reward funding | Business-funded; platform enforces assurance by risk tier; no platform guarantee fund. |
| Random-draw competitions | Disabled by default per country until legal review enables them. |
| Brand | Working name **VYBE BUSINESS**, original logo mark. |
