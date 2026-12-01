# Data model

PostgreSQL. UUID primary keys, `timestamptz` audit columns, lifecycle `status` enums instead of hard deletes, money as integer minor units + ISO-4217 currency. JSONB only for flexible settings. Schema source: [packages/db/src/schema.ts](../packages/db/src/schema.ts); migrations in `packages/db/migrations`.

## Implemented (M1)

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--o{ sessions : has
  users ||--o{ consents : records
  users ||--o{ business_members : "member of"
  businesses ||--o{ business_members : has
  users ||--o{ businesses : owns
  categories ||--o{ businesses : classifies
  countries ||--o{ regions : contains
  countries ||--o{ country_policies : governs
  countries ||--o{ businesses : "operates in"
  businesses ||--o{ audit_logs : "scoped to"
  users ||--o{ audit_logs : "actor of"

  users { uuid id PK; text email UK; text password_hash; date birth_date; text country; enum status; enum platform_role }
  user_profiles { uuid user_id PK; text handle UK; text display_name; text[] interests; bool private_account }
  sessions { uuid id PK; text token_hash UK; timestamptz expires_at; timestamptz revoked_at }
  consents { uuid id PK; text kind; bool granted; text document_version }
  businesses { uuid id PK; text slug UK; text name; enum verification_status; enum status }
  business_members { uuid id PK; enum role; jsonb permission_overrides; enum status }
  country_policies { uuid id PK; text feature_key; bool enabled; jsonb age_rule; int policy_version }
  audit_logs { uuid id PK; text action; text target_type; jsonb metadata; text request_id }
```

Key constraints: case-insensitive unique email, handle and slug (functional indexes on `lower()`); one membership row per (business, user); sessions store only an HMAC of the cookie token.

## Planned (M2–M7)

| Milestone | Tables |
|---|---|
| ~~M2~~ ✅ | `media_assets`, `videos`, `video_metrics_daily`, `video_view_dedupe`, `business_follows`, `video_likes`, `video_saves`, `comments`, `moderation_cases` (intake) — implemented in migration `0001_content_and_social` |
| ~~M3~~ ✅ | `products`, `product_variants` (SKU unique per business among live variants), `product_images`, `video_products`, `product_metrics_daily`, `business_metrics_daily`, `view_dedupe` — migration `0002_catalog_and_analytics` |
| ~~M4~~ ✅ | `competitions` (rubric/eligibility/entry rules as JSONB), `competition_rule_versions` (immutable snapshots + official rules), `competition_prizes` (risk tier, assurance status), `participant_rewards` (cap, committed inventory), `assurance_evidence`, `competition_products`, `competition_entries` (eligibility & metric snapshots, public consent), `competition_scores`, `competition_results`, `competition_awards` (unique per competition/user/kind) — migration `0003_competitions` |
| ~~M5~~ ✅ | `prize_reservations` (unique per prize/reward), `reward_liability_ledger` (check `issued ≤ reserved`), `fulfillment_cases` (unique per award; status, evidence level, deadlines, dispute fields, `replaces_case_id`), `fulfillment_private` (AES-256-GCM ciphertext, purge timestamp), `fulfillment_events` (append-only), `carrier_events` (webhook idempotency), `winner_publications` (consent, location level, media permission), `business_fulfillment_metrics`, `notifications` (unique `user_id, dedupe_key`); `businesses.competitions_frozen_at/_reason` — migration `0004_fulfillment` |
| ~~M6~~ ✅ | `notification_preferences` (JSONB, locked channels forced on read), `notification_deliveries` (per notification × channel: queued/sent/suppressed/failed + reason), `jobs` (durable queue, unique `dedupe_key`), `email_tokens` (HMAC only, single-use), `business_subscriptions` (marketing opt-in + suppression list), `business_blocks` (either side), `broadcasts` (audience JSONB, consent basis, aggregate stats), `conversations` (one per person–business, status, assignment, labels, read markers, first response, escalation), `messages` (visible/held), `saved_replies`; `notifications` gained `category`, `in_app_visible`, `broadcast_id`, `clicked_at` — migration `0005_messaging` |
| ~~M7~~ ✅ | `enforcement_actions` (immutable; strike, automatic, reversal), `appeals` (one per action), `user_mfa` (encrypted TOTP secret, hashed recovery codes, last step), `mfa_challenges`, `stories` + `story_views`, `live_events` + `live_messages` + `live_timeouts` + `live_presence`, `ad_campaigns` (budget, spend in milli-minor units) + `ad_impressions` (per viewer per day) + `ad_daily`; `sessions.mfa_verified_at`; `moderation_cases.enforcement_id`; policy rows for `stories`, `live`, `ads` — migration `0006_trust_and_safety` |

Idempotency for reward issuance and fulfilment relies on unique constraints (`competition_awards` per competition/user/kind, `fulfillment_cases.award_id`, `carrier_events.event_id`, `notifications(user_id, dedupe_key)`), the ledger check constraint, and optimistic status guards on every case transition. See [fulfillment.md](fulfillment.md).


## Expansion X1 (migration `0007_x1_foundations`)

Additive only: new tables and nullable/defaulted columns. Rollback SQL: [expansion/rollback-0007.sql](expansion/rollback-0007.sql).

| Table / column | Purpose |
|---|---|
| `feature_flags` | Overrides for code-defined flags (`FEATURE_FLAGS` in `@vybe/domain`): state, percentage, countries, reason, who changed it |
| `ledger_entries` | Append-only points and money-owed ledger. Unique `(ledger, idempotency_key)` makes postings retry-safe; balances are sums. Debits take an advisory lock per account and check the balance in the same transaction |
| `support_cases`, `support_case_events` | One case model (reference like VB-7K3Q9P, category, responsibility business/platform, typed link, response deadline, assignment). Events are immutable history; internal notes flagged |
| `business_verifications` | One row per check: level, status, method, private details and documents, reviewer, expiry. One pending request per business and level (partial unique index). `businesses.verification_status` stays as a summary kept in sync ("verified" = active registration check) |
| `translations`, `translation_reports` | Machine translations keyed by source and a hash of the source text (edits invalidate). Originals are never changed |
| `products.kind`, `duration_minutes`, `service_location`, `fulfillment_options`, `pickup_note`, `tags` | Services in the catalog and product fulfilment details |
| `users.time_zone` | Preferred time zone (`users.locale` already existed) |

Data step: businesses verified before X1 get a registration-level check (method `legacy_manual_review`, valid one year from the migration).


## Expansion X2 (migration `0008_x2_business_tools`)

Additive only. Rollback: [expansion/rollback-0008.sql](expansion/rollback-0008.sql).

| Table / column | Purpose |
|---|---|
| `businesses.time_zone`, `businesses.passport_hidden` | Booking time zone (defaulted per country by the migration) · Passport sections hidden by the business |
| `products.bookable`, `buffer_minutes`, `min_notice_hours`, `max_advance_days`, `cancel_hours`, `auto_confirm` | Booking settings for services |
| `business_hours`, `business_closures` | Weekly opening hours (minutes after local midnight) and closed dates |
| `bookings` | Appointments with a reference, the business time zone snapshot, status (requested → confirmed → completed / cancelled / declined / no_show), late-cancel flag, reminder timestamp, idempotency key per customer. Overlaps are prevented by re-validating the slot inside a transaction holding a per-business advisory lock |
| `crm_contacts`, `crm_notes`, `crm_follow_ups` | One record per customer or lead per business; notes and follow-ups stay inside the business. Erase removes notes, follow-ups and entered details |
| `loyalty_programs`, `loyalty_rewards`, `loyalty_members`, `loyalty_redemptions` | Program settings and terms, rewards, memberships with member codes, single-use reward codes. Points are `ledger_entries` (ledger `loyalty_points`, scope = business) |
| `business_score_snapshots` | One Growth Score per business per day (computed; no ad inputs) |
| `reviews` | Unique per interaction (`basis_type`, `basis_id`); status visible / held / hidden |


## Expansion X3 (migration `0009_x3_discovery_creators`)

Additive only. Rollback: [expansion/rollback-0009.sql](expansion/rollback-0009.sql).

| Table / column | Purpose |
|---|---|
| `businesses.city` | Curated city id (`CITIES` in `@vybe/domain`) for local discovery. No addresses or coordinates stored |
| `feed_feedback` | The viewer's own hide / show-less choices; reset deletes them |
| `creator_profiles` | Opt-in creator profile (18+): headline, categories, city, availability, rates note, portfolio, whether to share audience stats |
| `sponsorship_briefs`, `creator_applications` | Briefs with fee range, deliverables, usage rights, countries; one application per creator per brief |
| `collaborations`, `collaboration_deliverables` | Agreement (fee, usage rights, due date, terms acceptance) and deliverables (pending → submitted → changes_requested / approved). Completion posts the fee to `ledger_entries` (ledger `creator_earnings`, idempotent) |
| `affiliate_offers`, `affiliate_links` | Offers (commission in basis points, attribution window, hold days, products) and creators' codes with click counts |
| `affiliate_conversions` | Signed purchase / refund reports, unique per (link, order, event); review flag; release time. Commission moves pending → available in the ledger after the hold |
| `business_postback_keys` | The business's postback signing secret, encrypted with `FULFILLMENT_DATA_KEY` (needed to verify HMACs), plus last four characters |


## Expansion X4 (migration `0010_x4_competitions_community`)

Additive only. Rollback: [expansion/rollback-0010.sql](expansion/rollback-0010.sql).

| Table / column | Purpose |
|---|---|
| `competitions.judging_config` | Voting caps, hybrid weights, objective metric, panel-only (`judgingConfigSchema`) |
| `competitions.votes_reviewed_at/by/note` | Staff review of flagged voting |
| `competition_entries.claimed_value, evidence_note, objective_status, verified_value, verification_note, verified_by, verified_at` | Objective challenges |
| `user_profiles.chain_invites` | Who may invite this person to chains |
| `competition_votes` | One per voter per entry; `valid` / `voided` with reason |
| `competition_judges` | Invited expert judges, status, conflict declaration |
| `competition_disqualifications` | Rule, reason, appeal statement and Support case, decision |
| `challenge_chains`, `chain_links`, `chain_invitations` | Chains, response lineage (parent, depth), invitations |
| `achievement_awards` | Subject (user/business), code, evidence, expiry, revocation |
| `communities`, `community_members`, `community_posts` | Business communities, roles/mutes/bans, posts and replies with moderation state |

Cash prizes post to `ledger_entries` (ledger `creator_earnings`, kind `competition_prize`): pending when awarded, available when the winner confirms receipt, reversed if it expires or is cancelled.

## Expansion X5 (migration `0011_x5_commerce_live`)

Additive. Existing live events get `replay_enabled = false` (they never offered the choice). Rollback: [expansion/rollback-0011.sql](expansion/rollback-0011.sql).

| Table / column | Purpose |
|---|---|
| `ad_campaigns.format, cta, product_id, competition_id, interests, schedule, attribution_days` | Builder settings |
| `ad_campaigns.estimate, launch_confirmed_at, client_request_id` | The labelled estimate shown at launch, the explicit confirmation, and idempotency (unique per business) |
| `ad_campaigns.conversions, conversion_value_minor`, `ad_daily.conversions, conversion_value_minor` | Reported purchases and value, net of refunds |
| `ad_clicks` | One click id per viewer, campaign and day (only for viewers who were served the ad) |
| `ad_conversions` | Signed purchase and refund reports; unique per business, order and event |
| `live_events.broadcast_type, pinned_product_ids, disclosures, replay_enabled` | Live shopping settings |
| `live_pin_events` | When each product was pinned and unpinned, with the price and availability then |
| `live_captions` | Host-typed captions (visible or removed) |
| `live_product_taps` | Unique people per product, live or replay |
