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
| M5 | `prize_reservations`, `prize_fulfillment`, `fulfillment_events` (append-only), `reward_claims` (unique claim per user/reward), `reward_liability_ledger`, `winner_publications`, `business_fulfillment_metrics` |
| M6 | `conversations`, `messages`, `broadcasts`, `broadcast_deliveries`, `notification_events` (dedupe_key unique), `notification_preferences` |
| M7 | `moderation_cases`, `appeals`, `ad_campaigns`, `ad_creatives`, `stories`, `live_events` |

Idempotency for reward issuance and fulfillment (M5) will rely on unique constraints (e.g. `reward_claims(campaign_id, reward_id, user_id)`) plus idempotency keys on provider webhooks, inside transactions.
