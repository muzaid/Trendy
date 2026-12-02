# VYBE BUSINESS

A global video-commerce, social and **competition** platform. Businesses publish short videos, showcase products and run competitions with ranked prizes **plus a guaranteed reward for every eligible participant** — with every prize tracked from reservation to delivery.

> **Status: Milestones 1–8 complete** (foundation; video feed & social; catalog & analytics; competition engine; prize fulfilment & Winners Center; notifications, inbox & broadcasts; Trust & Safety, MFA, stories, live & ads; hardening, CI, staging artifacts, billing statements & mobile kickoff). **Expansion X1–X5 complete** (foundations, business tools, discovery & creators, competitions & community, commerce, ads & live); X6 planned. See [docs/implementation-plan.md](docs/implementation-plan.md) for the roadmap.

## Quick start

Requirements: **Node 24+** and **pnpm 10**. No Docker or PostgreSQL needed locally — development uses an embedded PostgreSQL (PGlite) stored in `.data/pglite`, and uploaded media is stored in `.data/media`.

**Optional: ffmpeg** on your PATH (or `FFMPEG_PATH`). With it, uploads are probed server-side (duration/dimension limits) and get an automatic cover frame. Without it, uploads still work but skip those checks.

> Upgrading from Milestone 1? Run `pnpm db:reset` once (with the API stopped) to apply the new tables and load the demo videos.

```powershell
pnpm install
pnpm db:reset      # create schema + load demo data
pnpm dev           # API on :4000, web on :3000
```

Open http://localhost:3000. If port 3000 is busy, run the web app on another port and allow it in the API:

```powershell
$env:WEB_ORIGIN="http://localhost:3100"; pnpm dev:api
```

```powershell
pnpm --filter @vybe/web exec next dev --port 3100
```

API docs (OpenAPI / Swagger UI): http://localhost:4000/api/docs

### Demo accounts (local only)

All use the password `VybeDemo2026!` (defined in [packages/db/src/seed.ts](packages/db/src/seed.ts)).

Business owners (Layla, Jake, Priya, Hamza, Lena) have **business accounts**: they open in Studio, see their own competitions with participants and stats, and can't enter, vote in or like competition entries. Everyone else has a **personal account**. Team members such as Omar and Arjun are personal accounts with Studio access. People switch in Settings → Account type (`PUT /me/account-type`), and the server refuses a switch while entries are open or a business is still owned.

| Email | Who |
|---|---|
| layla@saffronandsalt.example | Owner · Saffron & Salt Kitchen (UAE, verified) |
| omar@saffronandsalt.example | Content editor · Saffron & Salt |
| jake@northwindoutdoor.example | Owner · Northwind Outdoor (US) |
| priya@lumenskin.example | Owner · Lumen Skin Lab (UK, verification pending) |
| arjun@example.com | Consumer + Analyst at Pixel Forge |
| compete@example.com | Consumer ready to compete: UK adult, verified, follows every business, no entries yet, so it can enter every demo competition. Add it to an older local database with `pnpm db:demo-competitor`. |
| sofia@example.com, maya@example.com | Consumers |
| ben@example.com | Consumer · won 3rd place in Trail Story (unclaimed — try claiming it) |
| tom@example.com | 15-year-old consumer (age-gated features) |
| trust@vybe.example | VYBE moderator (moderation queue, competition review, disputes, ads review) |
| ops@vybe.example | VYBE admin (can change country policy; reviews appeals of the moderator's decisions) |
| lena@pixelforge.example | Owner · Pixel Forge (try Inbox and Audience & broadcasts) |
| marco@brewlab.example | Owner · Brew Lab Coffee (UK) · runs the Latte Art Showdown (public vote) |
| aisha@fitpulse.example | Owner · FitPulse Studio (UAE) · runs the 60-Second Plank Challenge (jury, two entries to review) |
| daniel@voltgadgets.example | Owner · Volt Gadgets (US) · Desk Setup Tour is finished, with winners |
| ananya@bloomhome.example | Owner · Bloom Home (India) · Small Space Makeover (jury + public vote) closes within a day |
| fatima@example.com | Consumer + content editor at FitPulse |
| zara@, diego@, liam@, ravi@, emma@, kofi@, isabela@example.com | Consumers with posts and entries across the new competitions |

Emails in development go to the **mock mailbox at http://localhost:3000/dev/mail** (or your web port). Nothing is really sent.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Run API and web together |
| `pnpm test` | Domain unit tests + API integration tests (in-memory Postgres) |
| `pnpm typecheck` | TypeScript across all packages |
| `pnpm db:generate` | Generate a SQL migration after changing `packages/db/src/schema.ts` |
| `pnpm db:migrate` / `db:seed` / `db:reset` | Apply migrations / seed an empty DB / drop everything and reseed |
| `pnpm db:demo-more` | Add the second demo batch (12 accounts, 4 businesses, 35 videos, 5 competitions) to a database seeded before it existed. Stop the API first. |

## Repository layout

```
apps/web            Next.js 16 — consumer app, Business Studio (/studio), future admin (/admin)
services/api        Fastify 5 REST API (/api/v1) with Zod validation + OpenAPI
packages/domain     Pure business rules: permissions, age gate, schemas (shared by web + api)
packages/db         Drizzle schema, SQL migrations, Postgres/PGlite client, seed data
docs/               Plan, data model, API, security & compliance, integrations, ADRs
```

## What works in Milestone 1

- **Accounts:** registration with country + date-of-birth age gate (per-country minimums), consent records, login/logout, opaque server-side sessions (hashed), profile editing, interests.
- **Businesses (tenants):** onboarding wizard, unique profile links, restricted categories auto-flagged for verification, public business profile, Studio workspace.
- **Team & roles:** owner / admin / campaign manager / content editor / support agent / analyst, permission overrides, invitations (accept/decline), role changes and removal with anti-escalation rules.
- **Security:** tenant isolation on every business-scoped route (non-members get 404), CSRF Origin check + SameSite cookies, rate limiting, timing-safe login, helmet headers, append-only audit log viewable in the Studio.
- **Design system:** "Ink & Volt" tokens, Bricolage Grotesque + Inter, buttons, fields, badges, alerts, empty states, skeletons, toasts, avatars, original logo.

## What works in Milestone 2

- **Feed** (`/feed`): immersive vertical player with For You (ranked, personalised), Following, Trending and Local tabs; autoplay of the visible video only, muted by default; keyboard (↑/↓, `m`), double-tap to like, buffering/error/offline states; infinite scroll. Ranking and metric definitions: [docs/feed-ranking.md](docs/feed-ranking.md).
- **Publishing** (`/create`): drag-and-drop upload with progress, client + server validation (type sniffing by magic bytes, 100 MB, 3 min), ffmpeg processing (duration, dimensions, cover frame), caption with hashtags, accessibility text, visibility (public / followers-only / private), paid-partnership label, draft or publish — as yourself or as a business you can publish for.
- **Social:** follow businesses, like, save, comment with one level of replies, share (native share sheet or copy link), report (videos, comments) into the moderation intake queue.
- **Discover** (`/discover`): search across videos, businesses and hashtags with category filters; trending hashtags; businesses to follow.
- **Business profile:** working Follow button, follower/video/like stats, Videos grid.
- **Studio → Content:** every video with status, moderation state, 28-day views, watch time and completion; publish drafts, archive, delete.
- **Profile:** your videos (with draft/review/private markers) and saved videos.
- **Seed content:** 12 short motion-graphic promo clips (generated with `pnpm --filter @vybe/db media:generate`, committed in `packages/db/seed-media`) with follows, likes, saves, comments and synthetic view metrics.

## What works in Milestone 3

- **Product catalog** (Studio → Products): products with up to 50 options (SKU, price, “was” price, stock or untracked), up to 8 images, category, currency, shipping countries, delivery and returns text, and a merchant checkout link. Draft / publish / unpublish / archive. SKUs are unique per business. Restricted categories (health, finance) are held for policy review before they appear publicly.
- **Shoppable videos:** tag up to 5 of your products on a video (while posting, or later from Studio → Content). Viewers see product chips on the video and tap through to the product page.
- **Product pages** (`/p/:id`): gallery, option picker with sold-out states, price and discount, availability for the viewer's country, delivery/returns, seller identity, “Seen in videos”, related products. **Buy** sends the shopper to the merchant's own checkout (MVP decision: no platform payments) with UTM attribution; VYBE records the click.
- **Shop** tab on business profiles, **Deals** feed tab (videos tagging on-sale products), product results in Discover.
- **Analytics** (Studio → Analytics, 7/28/90 days): KPI tiles with change vs the previous period and sparklines; daily trend chart (crosshair tooltip, keyboard navigable, table view); top videos and products with click-through rate; follower countries with a privacy threshold (countries with fewer than 5 followers are not broken out); CSV export (audited). The Overview shows a 7-day summary.
- **Tracking:** profile views, product views, product taps from videos, checkout clicks, follows/unfollows. Unique viewers are counted per day with a hashed key; no raw view logs or IP addresses are stored.

## What works in Milestone 4 — competitions

Full design: [docs/competitions.md](docs/competitions.md).

- **Builder** (Studio → Competitions): a 7-step wizard — basics & schedule, who can enter (countries, age, account age, follow requirement), how to enter (instructions, hashtag, entry limits, video length, featured products), judging (jury rubric, most engagement, or policy-gated random draw), ranked prizes and special awards, the **everyone-wins participant reward** (criteria, cap, committed inventory), and review & launch. A live **launch checklist** and **prize liability** panel show exactly what's missing.
- **Prize assurance:** prizes are tiered by value. Higher-value prizes need evidence (invoice, inventory photo, funding confirmation) and **VYBE staff review** before going live; verified prizes are labelled “Verified by VYBE”, others “Declared by sponsor”.
- **Official rules** are generated from the settings, shown before entry, and locked as a version at launch.
- **Consumer side:** Compete hub (open / upcoming / ended, “open in my country”), competition pages with countdown, prizes, reward, how to enter, how winners are chosen and official rules; a live eligibility check that explains every reason you can't enter; entering with an existing video or by posting a new one; My entries with status, rejection reasons and awards; Competitions feed tab; Competitions tab on business profiles.
- **Running it:** entry review (accept, or reject with a reason), automatic open/close on schedule (engagement frozen at close), judging with rubric sliders, finalisation with special awards, public results that only name winners who opted in.
- **Staff review queue** at `/admin/competitions` (moderator/admin accounts only; demo: `trust@vybe.example`).
- **Seed:** one competition in each state — active (Spice Challenge), finalized with results (Trail Story), scheduled (Cosy Village), in review (Handloom Story Awards) and an incomplete draft (Glow Routine Review).

## What works in Milestone 5 — prize fulfilment & Winners Center

Full design: [docs/fulfillment.md](docs/fulfillment.md).

- **Obligations ledger:** prizes and the participant reward are reserved at launch. A database constraint stops any prize being issued beyond its quantity.
- **My rewards** (`/me/rewards`):
  - claim with an eligibility re-check and an encrypted shipping address or delivery email;
  - a status timeline, and codes visible only to the winner;
  - "I received it" and "Report a problem";
  - Winners Center privacy controls: listing, location level, video thumbnail.
- **Studio → Prize fulfillment:**
  - health KPIs and the obligations ledger;
  - case filters (needs action, waiting, in transit, overdue, disputed, completed);
  - case sheets: decrypted address (audited), ship with tracking, issue code, mark delivered with proof, respond to disputes;
  - bulk "preparing" and a shipping-manifest CSV export (audited).
- **Trust rules:**
  - public labels come from verified evidence; sponsor self-reports are labelled "sponsor-reported";
  - disputes stay open until VYBE staff decide;
  - unclaimed prizes pass to the next eligible entrant;
  - overdue prizes notify everyone involved, and repeated misses freeze the sponsor's new competitions.
- **Staff queue** at `/admin/fulfillment`: disputes (decide with a note), overdue prizes, frozen sponsors (lift with a note).
- **Winners & Rewards Center** (`/winners`):
  - consent-only listings;
  - filters: worldwide, country, region, category, period, placing, delivery status, plus search;
  - totals and a weekly trend.

  Sponsor on-time delivery rate appears on business profiles once enough prizes are due.
- **Notifications:** an in-app bell and a `/notifications` page, deduplicated (email and push in M6).

## What works in Milestone 6 — notifications, inbox & broadcasts

Full design: [docs/messaging.md](docs/messaging.md). Job queue: [ADR 0002](docs/adr/0002-job-queue.md).

- **Notification settings** (`/me/settings/notifications`):
  - categories × channels (in VYBE and email; push marked "Soon"); security and in-app prize notices are always on;
  - quiet hours in your own time zone;
  - a weekly cap on business updates, and marketing-email consent;
  - your subscriptions and blocked businesses;
  - a "Recent emails" log showing what was sent or held back, and why.
- **Delivery pipeline:**
  - idempotent events, with in-app plus email queued on a durable job queue;
  - retries with backoff, permanent failures logged;
  - quiet hours respected; every decision written to a delivery log.
- **Account emails:**
  - email confirmation, with a banner and resend;
  - forgot/reset password (no account enumeration; single-use 30-minute links; signs out everywhere);
  - change password (signs out other devices);
  - new-device sign-in alerts.
- **Inbox:**
  - people message businesses from their profile (`/inbox`);
  - businesses reply from **Studio → Inbox**: request/open/assigned/escalated/closed views, assignment, labels, saved replies, escalation to owners, block, response-time metric;
  - spam limits, and flagged messages held for review.
- **Broadcasts** (**Studio → Audience & broadcasts**):
  - sent only to people who tapped **Get updates** (or, for reward and service notices, to competition participants);
  - the audience estimate, exclusions with reasons, send limits and quiet-hours behaviour are shown before sending;
  - per-business and per-person frequency caps; never sent to minors; scheduling and cancel;
  - aggregate delivered/opened/clicked/unsubscribed/reported stats;
  - recipients can *Stop updates*, *Report spam*, or use one-click email unsubscribe.
- **Also notified:** comment replies, comments on your business's videos, entry accepted or rejected, competition results, inbox assignments and escalations.

## What works in Milestone 7 — Trust & Safety, MFA, stories, live & ads

Full design: [docs/trust-and-safety.md](docs/trust-and-safety.md).

- **Moderation** (`/admin/moderation`):
  - reports and automated flags grouped per item, with child safety and fraud first;
  - decisions are enforced immediately (remove, restrict or suspend the account or business), audited and explained to the person affected;
  - repeat offenders are restricted after 3 violations and suspended after 5, within 90 days.
- **Appeals:**
  - people appeal at `/me/appeals` (once, within 30 days);
  - a *different* moderator reviews at `/admin/appeals`;
  - overturning restores the content and removes the strike.
- **Business verification queue** (`/admin/verification`). Verification is required to advertise.
- **Country policy engine** (`/admin/policies`): a versioned country × feature matrix with age rules. Admin-only edits, each needing a reason, take effect immediately for stories, live, ads, competitions and broadcasts.
- **Two-step verification:**
  - authenticator app (TOTP) with recovery codes, required at login once enabled;
  - required for staff when `REQUIRE_STAFF_MFA` is on (default in production);
  - step-up codes before sensitive business actions: finalising results, broadcasting, team changes, ads.
- **Stories:**
  - 24-hour stories from **Studio → Stories**, with product, competition or link stickers;
  - a rail on Discover and business profiles;
  - unique view counts.
- **Live:**
  - schedule and go live from **Studio → Live events**;
  - a live room with pinned products, a linked competition and viewer count;
  - moderated chat with slow mode, blocked words, timeouts and message removal;
  - 18+ events, reporting, and emergency stop (business or VYBE staff).
- **Ads v1:**
  - **Studio → Ads**: promote one of your videos to adults in chosen countries; reviewed by staff;
  - labelled "Sponsored" in For You, at most one per page;
  - 3 per person per day, paced evenly, stopping at the budget;
  - stats per campaign, and a public **ad library** (`/ads/library`).

## What works in Milestone 8 — hardening, CI, staging & mobile kickoff

- **Security review** ([docs/security-review.md](docs/security-review.md)):
  - client IPs can no longer be spoofed through `X-Forwarded-For` (`TRUST_PROXY`);
  - production cookies are `Secure` by default;
  - production refuses to start without `DATABASE_URL`;
  - Content-Security-Policy on every page, and HSTS in production.
- **Observability:**
  - `x-request-id` on every response;
  - readiness check `/api/v1/health/ready` (database and job queue);
  - Prometheus metrics at `/api/v1/metrics` (token-protected in production).
- **Accessibility:** axe WCAG 2.1 AA audit with 0 violations across consumer, Studio and admin pages ([docs/accessibility.md](docs/accessibility.md)).
- **Performance:** a repeatable latency check (`pnpm --filter @vybe/api perf`), and the ad-serving fix ([docs/performance.md](docs/performance.md)).
- **CI** (`.github/workflows/ci.yml`):
  - typecheck, tests, web build and dependency audit;
  - the API suite on real Postgres 16;
  - Docker image builds.
- **Staging artifacts:** Dockerfiles, `docker-compose.staging.yml` and a runbook ([docs/deployment.md](docs/deployment.md)). **Nothing is deployed.**
- **Billing statements** (**Studio → Billing**): monthly ad spend per campaign and day. Marked "Not charged" because no payment provider is connected.
- **Mobile app kickoff** (`apps/mobile`, Expo): feed, log in with two-step verification, and rewards. **Not installed or run yet**; see [apps/mobile/README.md](apps/mobile/README.md).

## Expansion (25 approved additions)

Planning: [docs/expansion/m0-assessment.md](docs/expansion/m0-assessment.md) · progress: [docs/expansion/checklist.md](docs/expansion/checklist.md).

**X5 — commerce, ads & live (done):**

- **Smart Campaign Builder** (Studio → Ads → Create a campaign): goal, video and button, countries, ages and people's own chosen interests, budget, dates and optional days/hours in a time zone, a live preview, labelled estimates (exact impressions the budget buys; audience as a range; taps and purchases only from your own past results), and an explicit confirmation of the amount before review.
- **Purchase campaigns and conversions** (Studio → Conversions): a tap on the ad gives a click id that travels to your checkout; your store reports purchases and refunds with a signed postback. Only reported, signed purchases count; rates appear only above minimum volumes.
- **Live shopping:** broadcast types, disclosures (paid partnership, gifted products, commission links), up to three pinned products with "sold by", price-when-pinned and availability notes, host-typed captions, a control room with stream health (labelled "not measured" on the mock provider), product taps, an after-event summary, and 30-day replays with captions, chat and the pin timeline.

**X4 — competitions & community (done):**

- **New judging formats:** public vote (verified-email accounts of a minimum age, one vote per entry, daily caps, no self- or sponsor-votes, counts hidden until results), jury + public vote with published weights (jury ≥ 50%), and objective challenges where the sponsor verifies each claimed result. Every method publishes its tie rule.
- **Expert panels:** businesses invite judges by handle; judges declare conflicts before scoring and can't score conflicted entries. Optional panel-only scoring.
- **Integrity and fairness:** suspicious voting is flagged and must be reviewed by VYBE staff before results; businesses disqualify with a named rule and reason; entrants appeal to VYBE (not the business) through the Support Center, and results wait for the decision.
- **Prize Vault** (`/me/rewards`): who issued each prize, their contact, the rules version, a help link; cash prizes are claimable and recorded in Earnings (pending → confirmed when you receive it).
- **Challenge Chains** (`/chains`): answer a video with your own; lineage, invitations with per-person settings and daily limits. Joining never enters a competition by itself.
- **Achievements & reputation** (`/me/achievements`): earned only from recorded activity, stored with evidence, some expire, staff can revoke with a reason, appeals via Support. Nothing can be bought.
- **VYBE Global Champions** (`/champions`): consented winners with delivered prizes from verified businesses, plus recognised sponsors.
- **Business Communities** (`/communities`, Studio → Communities): rules accepted on joining, business-team and member moderators, mute/ban, reporting to VYBE, anti-spam limits (no links for 24 h, post and reply rate limits).

**X3 — discovery & creators (done):**

- **Personalised feed:**
  - every For You video says why it's there (follows, chosen interests, recent likes and saves, country, popularity);
  - "Not interested" and "Show less" for a business or topic, with reset at `/me/settings/feed`;
  - no source shows three times in a row;
  - no sensitive-trait inference, and no ranking on watch time alone.
- **Product discovery:** "Similar from other businesses" on product and service pages.
- **Trend Radar** (`/trends`): rising hashtags by window, country and category. Every trend says why, and links videos, businesses and competitions. Small or single-account topics are withheld.
- **Local discovery** (`/local`): businesses, offers, live events and competitions in and around a chosen city. "Near me" picks the nearest city in the browser; location isn't stored.
- **Creators:**
  - opt-in creator profiles (18+), a directory, and a creator hub;
  - sponsorship briefs and applications;
  - collaborations with fee, deliverables, usage rights and due date. Deliverables must be marked "Paid partnership" before approval.
- **Affiliates:** offers with commission, attribution window and returns hold; creator codes and `/r/CODE` links; "Affiliate link" notices; signed merchant postbacks for sales and refunds; velocity holds.
- **Earnings Center** (`/me/earnings`): campaign fees and commissions by status (confirmed, pending, on hold). **Payouts aren't available**: amounts are records, and businesses pay creators directly.

**X2 — business tools (done):**

- **Appointments & booking:**
  - opening hours and time zone, bookable services, a slot picker in the business's time zone;
  - requests or instant confirmation, reschedule and cancel windows (late cancellations flagged; no fees on VYBE);
  - reminders a day ahead, .ics calendar files;
  - no double booking, even with two simultaneous requests.
- **Customers (CRM):** contacts built from messages, bookings, loyalty and support cases. Notes, labels, stages, follow-ups with reminders, manual leads with consent, export and erase.
- **Loyalty:**
  - points per visit and per booking, tiers, rewards and birthday points (opt-in), with expiry after inactivity;
  - staff give points by member code, with limits; single-use reward codes.
- **Growth Score:** six explained factors with next steps. Ads and paid promotion never change it; it isn't a revenue forecast.
- **Business Passport & reviews:**
  - the business chooses which public sections to show;
  - reviews only from a completed booking or a used reward, moderated, reportable, with business replies.

**X1 — foundations (done):**

- **Feature flags** (`/admin/flags`): off, staff only, percentage rollout or on, optionally per country. Admin-only, audited.
- **Support & Dispute Center** (`/support`, Studio → Support cases, `/admin/support`):
  - case IDs, evidence photos, response deadlines;
  - the business answers its own cases, customers can escalate to VYBE;
  - internal staff notes.
- **Business verification levels** (Studio → Verification, `/admin/verification`): contact, owner identity, registered business, and cleared for campaigns & prizes. Each says what it does and doesn't verify, and expires. Profiles list them.
- **Services in the catalog:** duration, location, booking by message (online booking is X2); product pickup/shipping options and tags.
- **Languages:**
  - English, plus Arabic and Urdu (right-to-left) for the shell, settings and Support Center; other pages are still English;
  - Arabic and Urdu are drafts pending professional review;
  - time-zone preference;
  - "See translation" on captions and descriptions.
- **Ledger** for points and money owed (used from X2).
- **End-to-end tests** with Playwright (`pnpm --filter @vybe/web e2e`).

### Launch readiness (X6)

- **Settings → Your data:** download everything linked to your account (JSON), or delete the account. Deletion is blocked, with the reason, while you own an active business or have a prize being delivered.
- **Separate worker process:** `PROCESS_ROLE=api|worker|all`. The minute ticks run once across instances.
- **Security inventories in CI:** anonymous writes, public reads, tenant isolation, kill switches, and the privacy data map.
- **Automated quality checks:**
  - an axe sweep of 62 pages;
  - 35 pages checked at phone width;
  - an HTTP load test (`pnpm --filter @vybe/api load`).
- **Go/no-go list:** [docs/production-readiness.md](docs/production-readiness.md). Ready for staging and a closed beta; a public launch has external blockers (email provider, staging load numbers, moderation, pen test, legal review).

## Mocked / not yet built (clearly labelled in the UI)

- **Machine translation is mocked in development** and unavailable in production until a provider is chosen. Mock output is labelled "not a real translation".
- **Cash prizes aren't paid through VYBE**: they're recorded in Earnings and the sponsor pays the winner directly.
- **No creator payouts**: the Earnings Center records what businesses owe; payment happens outside VYBE until a payout provider is connected.
- **No booking deposits or payments**: customers pay the business directly; VYBE doesn't charge fees. Calendar sync is a .ics download for now.
- **Verification is manual document review.** No automated identity or company-registry check yet; the verification page says so.


- **Live video is mocked**: `MockLiveProvider` loops one of the business's videos and the room says "Simulated stream (mock provider)". Chat and safety tools are real. A real provider (Mux, IVS, Cloudflare Stream) plugs into `LiveProvider`.
- **Ad billing is not connected to a payment provider**: monthly statements are calculated and shown in Studio → Billing, but nothing is charged. Pricing is a fixed CPM; auctions come later.
- **Business verification is manual**: there's no automated KYB/document provider yet.
- Staff MFA is **not enforced in development** by default (`REQUIRE_STAFF_MFA=true` turns it on); the admin header says so.

- **Email is mocked**: the `MemoryEmailProvider` shows messages at `/dev/mail` (development only) and sends nothing. Production logs a warning until a real provider (Postmark/SES/Resend) is configured.
- **Push notifications** need the mobile app to be finished and an APNs/FCM adapter. Real-time message delivery is polling-based (15 s) for now.
- **Region targeting** for broadcasts needs a user region field, which isn't collected yet. Country and language targeting work.

- **Carrier tracking is mocked.** The signed webhook (`POST /webhooks/carrier`) is real, but no carrier is connected. In development, the Studio case sheet has a "Mock carrier — development only" panel that simulates scans through the same code path.
- Cash-payout prizes can't be claimed in-app until a payment provider is connected. Winners are told to contact the sponsor or support.
- Deposit/escrow for high-value prizes needs the payment provider (with payouts); until then, staff review of evidence is the control. Seeded evidence images are placeholders.
- Risk tiers use indicative FX rates (development values).


- **Demo product images are generated placeholders** (packshot cards rendered with ffmpeg), and the seed's profile/product/view metrics are synthetic. Follower counts and follow metrics are real.
- Purchases and revenue are not tracked: checkout happens on the merchant's site. Conversion tracking (pixel/postback) and native checkout are later decisions.


- **Moderation is a mock** (`KeywordModeration`): it checks caption/comment text against a small list and never inspects video. Flagged items are held for review; the review UI is M7.
- Media is stored on local disk and streamed by the API (with HTTP range support). Production needs object storage + CDN + a transcoding provider (adaptive streaming).
- Search is Postgres text matching; similarity search is later.

Catalog & analytics (M3) · competition engine (M4) · prize fulfilment & Winners Center (M5) · notifications, inbox & broadcasts (M6) · Trust & Safety, MFA, stories, live & ads (M7) · billing, CI, deployment, accessibility pass (M8) · push with the mobile app, broadcasts, email delivery, password reset (M6) · moderation/admin, KYB verification, live, MFA (M7) · billing, CI, deployment (M8). Disabled controls show which milestone delivers them. See [docs/integrations.md](docs/integrations.md) for the provider adapter plan.

## Deployment

See [docs/deployment.md](docs/deployment.md) for the staging runbook (Docker, TLS, backups, rollback). In short: 
set `DATABASE_URL` to a managed PostgreSQL, `SESSION_SECRET` (32+ random bytes), `FULFILLMENT_DATA_KEY`, `CARRIER_WEBHOOK_SECRET`, `METRICS_TOKEN`, `NODE_ENV=production`, `WEB_ORIGIN` to the public web origin and `API_ORIGIN` (for the web app) to the internal API URL. Run one or more `PROCESS_ROLE=api` instances and at least one `PROCESS_ROLE=worker`. The API applies migrations on start. Never use the demo seed in production: `db:seed` and `db:reset` refuse to run with `NODE_ENV=production`. Before a public launch, see [docs/production-readiness.md](docs/production-readiness.md).
