# API (v1)

Base path `/api/v1`. Live OpenAPI/Swagger UI at `http://localhost:4000/api/docs` (non-production only); the spec is generated from the Zod schemas in [packages/domain/src/schemas.ts](../packages/domain/src/schemas.ts).

**Conventions**
- JSON bodies only; Zod validation on every body/params/query.
- Errors: `{ "error": { "code", "message", "details"?: [{ "path", "message" }], "requestId" } }`. Codes: `validation_failed`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `age_restricted`, `region_unavailable`, `internal_error`.
- Auth: httpOnly `vybe_session` cookie (SameSite=Lax). Mutations with a foreign `Origin` are rejected.
- Pagination: `{ data, nextCursor }`, pass `before=<cursor>`.
- Business-scoped routes return **404 to non-members** (no existence leak) and **403** to members lacking the permission.

## Implemented (M1)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | — | |
| POST | `/auth/register` | — | Age gate by country; rate-limited |
| POST | `/auth/login` | — | Generic error; constant-time; rate-limited |
| POST | `/auth/logout` | session | Revokes the session server-side |
| GET | `/me` | session | Profile, memberships with effective permissions |
| PATCH | `/me/profile` | session | |
| GET | `/me/invitations` | session | |
| POST | `/me/invitations/:id/accept` · `/decline` | session | Audited |
| GET | `/categories`, `/countries` | — | Cached 5 min |
| POST | `/businesses` | adult user | Owner membership + audit entry |
| GET | `/businesses/:slug` | — | Public fields only; hidden if suspended/closed |
| GET | `/businesses/:id/workspace` | member | |
| PATCH | `/businesses/:id` | `business.profile.edit` | Audited (field names only) |
| GET | `/businesses/:id/members` | member | Emails only with `business.members.manage` |
| POST | `/businesses/:id/members` | `business.members.manage` | Invite existing account; anti-escalation |
| PATCH | `/businesses/:id/members/:memberId` | `business.members.manage` | |
| DELETE | `/businesses/:id/members/:memberId` | manage, or self-leave | Owner cannot be removed |
| GET | `/businesses/:id/audit-logs` | `audit.view` | Cursor-paginated |

## Implemented (M2)

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/media/upload-sessions` | session (+ `content.publish` for a business) | Declares kind, MIME type, size; returns a PUT URL |
| PUT | `/media/uploads/:id` | session owner | Raw streamed body; size enforced while streaming; magic-byte check; ffmpeg probe + poster; one upload per session |
| GET | `/media/:id` | owner | Upload status for polling |
| GET | `/media/:id/file` | public if it backs an eligible video, else owner/team | HTTP Range (206/416) |
| DELETE | `/media/:id` | owner | Only if not attached to a video |
| POST | `/videos` | session | Draft or publish; hashtags parsed server-side; moderation on publish |
| GET | `/videos/:id` | — | Eligible videos; owners/team get a `preview` of non-public ones |
| PATCH | `/videos/:id` | owner or `content.manage` | Caption/visibility/status; re-moderates on change |
| DELETE | `/videos/:id` | owner or `content.manage` | Soft delete |
| GET | `/feed?tab=for_you\|following\|trending\|local` | — (Following needs session) | Cursor pagination |
| GET | `/businesses/:id/videos` | — | Public grid |
| GET | `/businesses/:id/content` | member with content or analytics permission | All statuses + 28-day metrics |
| GET | `/me/videos`, `/me/saved`, `/me/following` | session | |
| PUT/DELETE | `/videos/:id/like`, `/videos/:id/save` | session | Idempotent |
| GET/POST | `/videos/:id/comments` | GET public, POST session | One reply level; moderated |
| DELETE | `/comments/:id` | author (delete) or video owner / `content.manage` (hide) | |
| PUT/DELETE | `/businesses/:id/follow` | session | Returns follower count |
| POST | `/videos/:id/views` | — | `{ watchMs, completed }`; ≥2 s counts as a view |
| POST | `/videos/:id/shares` | — | |
| POST | `/reports` | session | Idempotent per reporter + target |
| GET | `/search?q=&type=&category=&country=&verified=` | — | Videos, businesses, hashtags |
| GET | `/trends/hashtags` | — | Last 14 days |

## Implemented (M3)

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/businesses/:id/products` | `catalog.manage` | Variants, images (own business uploads only), restricted-category review |
| PATCH | `/products/:id` | `catalog.manage` | Variants upserted by id or SKU; removed ones archived; publishing requires an https checkout link |
| GET | `/businesses/:id/catalog?status=&q=` | catalog / content / analytics permission | All statuses, SKU search, tagged-video counts |
| GET | `/products/:id/manage` | member | Full merchant view |
| GET | `/products/:id` | — | Public view (no SKU, stock or checkout URL); team gets a preview of non-public products |
| GET | `/products/:id/related` | — | Same business or category, nearest price |
| GET | `/businesses/:id/products` | — | Public shop |
| POST | `/products/:id/views` | — | `{ source: "page" \| "video" }` |
| POST | `/products/:id/outbound` | — | Checks availability for the viewer, records the click, returns the merchant URL with UTM parameters |
| PUT | `/videos/:id/products` | owner or `content.manage` | Up to 5, same business, not archived |
| GET | `/businesses/:id/analytics?days=7\|28\|90` | `analytics.view` | Series, totals, previous period, deltas, top videos/products, privacy-thresholded audience |
| GET | `/businesses/:id/analytics/export?days=` | `analytics.view` | CSV download; audited |
| POST | `/businesses/:id/views` | — | Profile view |

`GET /search` gained `type=products`; `GET /feed` gained `tab=deals`; video responses include tagged `products`.

## Implemented (M4)

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/businesses/:id/competitions` | `campaigns.manage` | Creates a draft |
| GET | `/businesses/:id/competitions` | campaign / judge / analytics | Studio list with entry counts |
| GET | `/competitions/:id/manage` | member | Draft, launch check, assurance, evidence, rule versions |
| PATCH | `/competitions/:id` | `campaigns.manage`, draft only | Whole configuration (prizes upserted by id) |
| GET | `/competitions/:id/launch-check` | member | Issues, liability, review items |
| POST | `/competitions/:id/evidence` | `campaigns.manage` | Image evidence for a prize or the reward |
| POST | `/competitions/:id/submit` | `campaigns.manage` | Requires three confirmations; snapshots rules; → review_pending / scheduled / active |
| POST | `/competitions/:id/withdraw-review`, `/cancel` | `campaigns.manage` | Cancel needs a reason |
| GET | `/competitions/:id/review-entries` | campaign / judge | Entries with videos, snapshots, scores |
| POST | `/entries/:id/review` | `campaigns.manage` | accept / reject (reason required) |
| POST | `/competitions/:id/start-judging` | `campaigns.manage` | All entries must be reviewed |
| PUT | `/entries/:id/score` | `competitions.judge` | Every rubric criterion 0–10 |
| POST | `/competitions/:id/finalize` | `campaigns.manage` | Idempotent; optional special awards |
| GET | `/competitions?status=&category=&eligibleOnly=&business=` | — | Public list |
| GET | `/competitions/:id` | — | Public detail + viewer eligibility, entries, awards; team/staff preview |
| GET | `/competitions/:id/gallery`, `/results` | — | Accepted entries; consent-aware results |
| POST | `/competitions/:id/entries` | session | Server-side eligibility & video checks |
| POST | `/entries/:id/withdraw` | entrant | While open |
| GET | `/me/entries` | session | Status, rank, awards |
| GET | `/admin/competitions` | moderator/admin (404 otherwise) | Review queue with evidence |
| POST | `/admin/competitions/:id/review` | moderator/admin | approve / reject (note, per-item targets) |

`GET /feed` gained `tab=competitions`.

## Implemented (M5)

Design: [fulfillment.md](fulfillment.md).

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/me/rewards` | session | Own cases, timeline, decrypted own claim data and code, publication settings |
| POST | `/fulfillment/:id/claim` | winner | `confirmEligible: true`; eligibility re-check; ships-to check; encrypted storage |
| POST | `/fulfillment/:id/confirm-receipt` | winner | → closed, `winner_confirmed` |
| POST | `/fulfillment/:id/dispute` | winner | Reason + details (+ optional own image); within 14 days of closing |
| PATCH | `/me/winner-publications/:id` | winner | consent, location level (none/country/region), media permission |
| GET | `/businesses/:id/fulfillment` | `fulfillment.manage` | Cases, ledger, metrics, reliability, freeze status |
| GET | `/fulfillment/:id` | `fulfillment.manage` | Case + decrypted claim data (audited `fulfillment.claim_data_viewed`) |
| POST | `/fulfillment/:id/prepare`, `/ship`, `/issue-code`, `/mark-delivered`, `/respond` | `fulfillment.manage` | State machine enforced; mark-delivered needs an image you uploaded |
| POST | `/businesses/:id/fulfillment/bulk-prepare` | `fulfillment.manage` | Up to 100 cases |
| GET | `/businesses/:id/fulfillment/manifest` | `fulfillment.manage` | CSV of claimed/preparing shipments (audited, `no-store`) |
| POST | `/webhooks/carrier` | HMAC (`X-Vybe-Signature`) | Raw-body HMAC-SHA256; idempotent by `eventId` |
| POST | `/dev/carrier/:id/simulate` | `fulfillment.manage`, **non-production only** | MOCK carrier scan |
| GET | `/admin/fulfillment?view=disputes\|overdue\|frozen` | moderator/admin | Ops queue with timelines and evidence |
| POST | `/admin/fulfillment/:id/resolve` | moderator/admin | `delivered_confirmed \| redeliver \| sponsor_at_fault_closed \| winner_claim_rejected` + note |
| POST | `/admin/businesses/:id/unfreeze` | moderator/admin | Note required; audited |
| GET | `/winners` | — | Consent-only; `scope, country, region, category, period, rank, status, q, cursor, limit` |
| GET | `/winners/stats` | — | Totals, top countries/categories, 8-week trend |
| GET | `/me/notifications`, `/me/notifications/unread-count` | session | Newest first, `before` cursor |
| POST | `/me/notifications/:id/read`, `/me/notifications/read-all` | session | Own notifications only |

`GET /businesses/:slug` gained `prizeReliability`. It is null until 3 prizes are due.

## Implemented (M6)

Design: [messaging.md](messaging.md). The brief's `GET /notifications` and `PATCH /notification-preferences` map to `/me/notifications` and `/me/notification-preferences`, and `GET /business/inbox` maps to `/businesses/:id/inbox`.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/me/notification-preferences` | session | Resolved preferences, categories, channels (push unavailable), marketing consent, subscriptions, blocks |
| PATCH | `/me/notification-preferences` | session | Partial channels, quiet hours (HH:MM + IANA zone), weekly cap, `marketingEmail` (writes a consent record) |
| GET | `/me/notification-deliveries` | session | Your last 30 email deliveries and suppression reasons |
| GET | `/me/notifications` | session | Only in-app-visible items; `fromBusiness` on broadcasts |
| POST | `/me/notifications/:id/read`, `/click`, `/unsubscribe`, `/report` | owner | Aggregate opens/clicks; stop updates; report → moderation case |
| PUT | `/businesses/:id/subscription` | session | `{ subscribed }` — "Get updates" (marketing opt-in) |
| DELETE | `/businesses/:id/block` | session | Unblock a business you blocked |
| POST | `/unsubscribe` | signed token | Human confirm page backend |
| POST | `/unsubscribe/one-click?token=` | signed token | RFC 8058 List-Unsubscribe-Post (form body) |
| GET | `/dev/mail` | **development only** | MOCK email outbox |
| POST | `/auth/verify-email`, `/auth/resend-verification` | token / session | Single-use, 48 h |
| POST | `/auth/forgot-password` | — | Always 202 with the same body |
| POST | `/auth/reset-password` | token | Single-use, 30 min; revokes all sessions |
| POST | `/me/password` | session | Current password required; revokes other sessions |
| GET | `/businesses/:id/broadcasts` | `audience.broadcast` | History with aggregate stats, limits, eligible competitions |
| POST | `/businesses/:id/broadcasts/estimate` | `audience.broadcast` | Counts only: segment, eligible, exclusions by reason, limits |
| POST | `/businesses/:id/broadcasts` | `audience.broadcast` | Moderated; limits enforced under a row lock; queued for `scheduledAt` |
| GET | `/broadcasts/:id` | `audience.broadcast` | Refreshes stats |
| POST | `/broadcasts/:id/cancel` | `audience.broadcast` | Scheduled only |
| POST | `/businesses/:id/conversations` | session (not team) | Start or continue; spam limits; moderation |
| GET | `/me/conversations` | session | Your threads with unread flags |
| GET | `/conversations/:id` | participant / `inbox.reply` | Marks read for your side; held messages visible to sender only |
| POST | `/conversations/:id/messages` | participant / `inbox.reply` | Unanswered cap for people |
| POST | `/conversations/:id/block`, `/unblock`, `/report` | participant / `inbox.reply` | Block from either side |
| PATCH | `/conversations/:id` | `inbox.reply` | status, assignment (inbox teammates only), labels |
| POST | `/conversations/:id/escalate` | `inbox.reply` | Notifies owners/admins; audited |
| GET | `/businesses/:id/inbox?view=` | `inbox.reply` | requests/open/mine/escalated/closed/blocked + counts + metrics |
| GET/POST | `/businesses/:id/saved-replies` · DELETE `/saved-replies/:id` | `inbox.reply` | Up to 50 |

`GET /businesses/:slug` gained `viewer.subscribed`, `viewer.blocked`, `viewer.canMessage` and `viewer.conversationId`.

## Implemented (M7)

Design: [trust-and-safety.md](trust-and-safety.md). The brief's `GET /admin/moderation-queue` and `POST /admin/moderation/:id/decision` map to `GET /admin/moderation` and `POST /admin/moderation/decide`, which decide per target, covering every case about it.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/admin/moderation?status=open\|closed&type=` | staff (+MFA if required) | Grouped per target, prioritised, staff-only previews |
| POST | `/admin/moderation/decide` | staff | `targetType, targetId, action, policy, note`; enforced, audited, notified; repeat-offender escalation |
| GET | `/me/enforcement` | session | Decisions about me / my businesses, appeal status, strikes |
| POST | `/enforcement/:id/appeal` | subject or business owner/admin | Once, within 30 days |
| GET | `/admin/appeals?status=` · POST `/admin/appeals/:id/decide` | staff | Different reviewer required; overturn reverses |
| POST | `/businesses/:id/verification-request` | `business.settings.manage` | → pending |
| GET | `/admin/verification` · POST `/admin/businesses/:id/verification` | staff | verified / rejected + note |
| GET | `/admin/policies` · GET `/admin/policies/history` | staff | Country × feature matrix |
| POST | `/admin/policies` | **admin** | New version with reason |
| GET | `/me/mfa` · POST `/me/mfa/setup`, `/enable`, `/verify`, `/disable` | session | TOTP; `verify` = step-up |
| POST | `/auth/mfa` | challenge | Second login step |
| POST | `/businesses/:id/stories` · DELETE `/stories/:id` | `content.publish` / `content.manage` | Policy-gated, moderated |
| GET | `/stories` · POST `/stories/:id/view` · GET `/businesses/:id/stories` | — / session / member | Rail, unique views, Studio list |
| POST | `/businesses/:id/live` · GET `/businesses/:id/live` | `campaigns.manage` | Schedule; list + provider info |
| POST | `/live/:id/start`, `/end`, `/cancel` | `campaigns.manage` | Start returns one-time ingest details |
| POST | `/live/:id/emergency-stop` | business moderators or staff | Audited |
| PATCH | `/live/:id/settings` | moderators | Slow mode, blocked words, pinned product |
| GET | `/live?business=` · GET `/live/:id` | — | Policy + 18+ gates |
| POST | `/live/:id/presence` · GET/POST `/live/:id/chat` | — / session | Slow mode, filter, moderation, timeouts |
| POST | `/live/messages/:id/remove` · POST `/live/:id/timeout` | moderators | |
| GET/POST | `/businesses/:id/ads` | `campaigns.manage` (+ step-up) | Verified businesses only; policy-checked countries |
| POST | `/ads/:id/pause`, `/resume`, `/click` | team / viewer | |
| GET | `/admin/ads?status=` · POST `/admin/ads/:id/review` | staff | |
| GET | `/ads/library?country=&q=` | — | Public transparency archive |

Also: `GET /feed?tab=for_you` may include one item with `sponsored: { campaignId, label }`, and `POST /reports` accepts `story`, `live_event`, `live_message` and `ad`.

## Implemented (M8)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health/ready` | — | 200 when the database answers and the oldest due job is under 15 min old; otherwise 503 |
| GET | `/metrics` | `Authorization: Bearer METRICS_TOKEN` | Prometheus text. Open in development without a token; 404 in production without one |
| GET | `/businesses/:id/billing` | `business.billing.manage` | Plan, payment provider status (not connected) and monthly ad statements with per-campaign lines |

Every response carries `x-request-id` (a valid incoming one is reused).

Video items (feed, profiles, search, saved) include `competition: { id, title, status, endAt, business } | null`. It's set when the video is an accepted entry in a running or finished public competition, so clients can label entries.

## Implemented (Expansion X1)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/flags` | — | Feature flags evaluated for the viewer |
| GET | `/admin/flags` · PUT `/admin/flags/:key` | staff · **admin** to change | `state` (off/staff/on/percentage), `percentage`, `countries`, required `reason`; audited |
| GET | `/locales` | — | Supported interface languages (direction, draft status) and whether translation is available |
| PATCH | `/me/regional` | session | `locale` (en/ar/ur), `timeZone` (IANA) |
| POST | `/translations` | — | `sourceType` (video_caption, product_description, business_description, comment), `sourceId`, `target`. Only content the viewer can see. Cached per source text; always labelled machine/mock |
| POST | `/translations/:id/report` | session | Once per person |
| POST | `/support/cases` | session | Category, subject, description, optional typed `link` (required for business categories), up to 5 evidence images. 5 per hour |
| GET | `/support/cases` · `/support/linkable` | session | My cases; my prizes and competitions to link |
| GET | `/support/cases/:id` | party or staff | Events (internal notes staff-only) and the viewer's allowed `actions` |
| POST | `/support/cases/:id/reply`, `/escalate`, `/resolve`, `/reopen`, `/close` | party or staff | State machine in `@vybe/domain` (`SUPPORT_TRANSITIONS`); optimistic concurrency; staff actions audited |
| GET | `/businesses/:id/support-cases` | `inbox.reply` or `fulfillment.manage` | The business's own cases |
| GET | `/admin/support?view=queue\|escalated\|overdue\|mine\|resolved` | staff | With counts |
| POST | `/admin/support/:id/assign` · `/admin/support/:id/note` | staff | Assignment; internal notes |
| GET | `/businesses/:id/verification` | member | Every level with status, expiry and what it does/doesn't verify |
| POST | `/businesses/:id/verification` | `business.settings.manage` | `level`: contact (emails a code) · identity · registration (documents) · campaign. Prerequisites enforced |
| POST | `/businesses/:id/verification/contact/confirm` | `business.settings.manage` | 6-digit code, 30 min, 5 attempts |
| GET | `/admin/verification-requests?status=` | staff | With details and document links |
| POST | `/admin/verification-requests/:id/review` · `/revoke` | staff | Not for your own business; audited; owner notified |

Changed: product create/update accept `kind` (product/service), `durationMinutes`, `serviceLocation`, `fulfillmentOptions`, `pickupNote`, `tags`; services publish without a checkout link. `GET /businesses/:slug` includes `verifications` (current checks in plain words).

**Removed:** `POST /businesses/:id/verification-request`, `GET /admin/verification` and `POST /admin/businesses/:id/verification` — replaced by the verification-level endpoints above (only the web app used them).

## Implemented (Expansion X2)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET · PUT | `/businesses/:id/opening-hours` | member · `catalog.manage` | Time zone, weekly hours (HH:MM, no overlaps), closed dates |
| PUT | `/products/:id/booking-settings` | `catalog.manage` | Services only; bookable needs opening hours. Notice, window, buffer, change window, auto-confirm |
| GET | `/products/:id/slots?from=&days=` | — | Free start times per local day in the business's time zone |
| POST | `/bookings` | session | `productId`, `variantId?`, `startAt`, `note?`, `idempotencyKey`. The slot is re-checked under a per-business lock |
| GET | `/me/bookings?when=` · `/bookings/:id` · `/bookings/:id/ics` | customer or business | Detail includes the caller's allowed actions; .ics calendar file |
| POST | `/bookings/:id/confirm`, `/decline`, `/cancel`, `/reschedule`, `/complete`, `/no-show` | per state machine | Late customer cancellations are flagged (no fee on VYBE); completing awards loyalty points |
| GET | `/businesses/:id/bookings?view=upcoming\|requests\|past` | `catalog.manage` or `inbox.reply` | |
| GET · POST | `/businesses/:id/customers` | `inbox.reply` | Contacts (synced from inbox, bookings, loyalty, support) · manual lead with consent |
| GET · PATCH · DELETE | `/businesses/:id/customers/:contactId` | `inbox.reply` · erase: `business.settings.manage` | Activity, notes, follow-ups, loyalty balance. Customers' VYBE email/phone never shown |
| POST · DELETE | `/businesses/:id/customers/:contactId/notes[/:noteId]` | `inbox.reply` | |
| POST | `/businesses/:id/customers/:contactId/follow-ups` · PATCH `/businesses/:id/follow-ups/:id` · GET `/businesses/:id/follow-ups` | `inbox.reply` | Assignee reminded when due |
| GET | `/businesses/:id/customers/:contactId/export` | `business.settings.manage` | JSON of everything the CRM holds |
| GET · PUT | `/businesses/:id/loyalty` | counter staff · `campaigns.manage` | Program settings, tiers, terms |
| POST · PATCH | `/businesses/:id/loyalty/rewards` · `/loyalty/rewards/:id` | `campaigns.manage` | |
| GET | `/businesses/:id/loyalty/members` | counter staff | Balances and tiers |
| POST | `/businesses/:id/loyalty/issue` | counter staff | By member code; per-issue and daily limits; idempotent `requestKey`; audited |
| POST | `/businesses/:id/loyalty/redemptions/lookup` · `/loyalty/redemptions/:id/use` | counter staff | A code works once |
| GET | `/businesses/:id/loyalty/public` | — | Program, rewards, terms; viewer's balance and tier |
| POST | `/businesses/:id/loyalty/join` · `/leave` · `/redeem` | session | Join needs `acceptTerms`; redeem is idempotent and checks balance and tier |
| GET | `/me/loyalty` | session | Cards, history, reward codes |
| GET | `/businesses/:id/growth-score` | `analytics.view` | Score, factors with explanations and actions, 90-day history |
| GET | `/businesses/:slug/passport` | — | Sections the business hasn't hidden (verification always shown) |
| PUT | `/businesses/:id/passport` | `business.profile.edit` | `hidden` sections |
| GET | `/businesses/:id/reviews` · `/businesses/:id/reviews/manage` | — · team | Public list · including held reviews |
| GET | `/me/reviewable` · `/me/reviews` | session | |
| POST | `/reviews` | session | `basisType` booking / loyalty_redemption + `basisId`; one per interaction; 60-day window; moderated |
| POST · DELETE | `/reviews/:id/reply` · `/reviews/:id` | business team · author | |

`POST /reports` accepts `targetType: "review"`; reviews are a moderation target (remove hides, appeals restore).

## Implemented (Expansion X3)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/feed?tab=for_you` | — | Items now include `reasons` (plain-language "why"). Hidden videos are excluded, "show less" demotes, and no source appears 3× in a row |
| POST | `/feed/feedback` | session | `kind`: hide_video / less_business / less_category, `targetId` |
| GET · DELETE | `/me/feed-preferences[?kind=&targetId=]` | session | List or reset feed controls |
| GET | `/products/:id/similar` | — | Same category and kind, other businesses, available to the viewer |
| GET | `/trends?window=24h\|7d\|28d&country=&category=` | — | Rising hashtags with signals, top videos, businesses and linked competition. Withholds topics below privacy or concentration thresholds (counts returned) |
| GET | `/cities` · `/local?city=&radius=0\|50\|150\|500` | — | Curated cities; businesses, offers, live events, competitions and videos in the area |
| PATCH | `/businesses/:id` | `business.profile.edit` | Accepts `city` (must be in the business's country) |
| GET · PUT | `/me/creator` | session (18+ to create) | Creator profile; portfolio must be your own public videos |
| GET | `/creators?category=&city=&q=` · `/creators/:handle` | — | Directory; audience stats only when the creator shares them |
| POST · GET | `/businesses/:id/briefs` · PATCH `/briefs/:id` | `campaigns.manage` | Sponsorship briefs with fee range, usage rights, apply-by, countries |
| GET | `/briefs` | — | Open briefs for the viewer's country, with the viewer's application status |
| POST | `/briefs/:id/apply` · GET `/me/applications` · POST `/applications/:id/withdraw` | creator | |
| GET | `/briefs/:id/applications` · POST `/applications/:id/shortlist`, `/decline`, `/accept` | `campaigns.manage` | Accept creates a collaboration offer (fee, due date, deliverables) |
| POST | `/businesses/:id/collaborations` | `campaigns.manage` | Invite a creator directly by handle (not team members) |
| GET | `/collaborations/:id` · `/me/collaborations` · `/businesses/:id/collaborations` | party | Allowed `actions` per side |
| POST | `/collaborations/:id/accept`, `/decline`, `/cancel` | per state machine | |
| POST | `/collaborations/:id/deliverables/:id/submit` | creator | Own published video, **must be marked Paid partnership** |
| POST | `/collaborations/:id/deliverables/:id/review` | business | approve / changes (with feedback). All approved → completed and the fee is recorded in the creator earnings ledger |
| POST · PATCH | `/businesses/:id/affiliate-offers` · `/affiliate-offers/:id` | `campaigns.manage` | Commission (bps), attribution window, hold, products, auto-approve, terms |
| GET | `/businesses/:id/affiliates` | `campaigns.manage` | Offers, creators' codes with clicks, sales and amounts owed; postback key last four |
| POST | `/affiliate-links/:id/approve` · `/reject` | `campaigns.manage` | |
| POST | `/businesses/:id/postback-key` | `business.settings.manage` | Creates or rotates the signing secret (shown once; stored encrypted) |
| GET | `/affiliate-offers` · POST `/affiliate-offers/:id/join` · GET `/me/affiliates` | — · creator | Codes like `HANDLE-7K2Q` |
| GET | `/r/:code` | — | Counts the click, redirects with `?aff=`. Product checkout links then carry `vybe_aff` and `vybe_click` |
| POST | `/affiliate/postback` | HMAC (`X-Vybe-Business`, `X-Vybe-Signature`) | purchase / refund; idempotent per order; attribution window; velocity holds |
| GET | `/me/earnings` | session | By category and bucket (confirmed / pending / on hold) with history. Payouts: not available |

Support cases accept `link.type: "collaboration"` (category campaign) from either party.

## Implemented (Expansion X4)

| Method | Path | Auth | Notes |
|---|---|---|---|
| PATCH | `/competitions/:id` | `campaigns.manage` | `judgingMethod` adds `public_vote`, `hybrid`, `objective`; `judgingConfig` holds voting caps, hybrid weights (jury ≥ 50%, total 100), objective metric, `panelOnly` |
| GET | `/competitions/:id` | — | Adds `judgingConfig` and `tieRule` (published tie-break) |
| GET | `/competitions/:id/gallery` | — | Adds `entries` (`entryId` per video) for voting |
| GET · POST | `/competitions/:id/vote-state` · `/competitions/:id/votes` | — · session | Verified email, account age, one vote per entry, daily cap (UTC), not the entrant, not the sponsor's team. Counts hidden until results |
| GET | `/competitions/:id/votes/summary` | team or staff | Valid/voided counts and integrity flags (≥ 10 votes and > 50% from accounts under 30 days, or > 50% within one hour) |
| POST | `/competitions/:id/votes/void` · `/votes/review` | staff | Void an entry's new-account or all votes with a reason; record the review. Finalising a flagged vote competition requires the review |
| GET | `/admin/vote-reviews` · `/admin/disqualification-appeals` | staff | Queues |
| GET · POST · DELETE | `/competitions/:id/judges[/:userId]` | team · `campaigns.manage` | Invite expert judges by handle (entrants refused), remove |
| GET | `/me/judging` | session | Invitations and panels |
| POST | `/competitions/:id/judging/accept` · `/decline` | invited judge | |
| PUT | `/competitions/:id/judging/conflicts` | panel judge | Required before scoring; conflicted entries can't be scored and never count |
| PUT | `/entries/:id/score` | team judge or panel judge | Rubric and hybrid methods; panel-only competitions refuse team scores |
| POST | `/competitions/:id/entries` | session | Objective challenges require `objective: { claimedValue, evidenceNote }` |
| PUT | `/entries/:id/objective` | `competitions.judge` | Verify (value) or reject (note) a claimed result |
| POST | `/entries/:id/disqualify` | `campaigns.manage` | Rule + reason; entrant notified |
| POST | `/disqualifications/:id/appeal` | entrant | Within 7 days, before results; opens a platform Support case |
| POST | `/disqualifications/:id/decide` | staff | `upheld` / `reinstated` with note; resolves the case. Finalising waits for open appeals |
| GET | `/me/entries` | session | Adds `disqualification` and `objective` |
| GET | `/me/rewards` | session | Adds issuer contact, verified flag, `prizeType`, rules version and URL |
| POST | `/fulfillment/:id/claim` | winner | Now also for cash (`payout`) prizes: the sponsor pays directly |
| POST · GET | `/chains` · `/chains/:id` · `/videos/:id/chain` | session · — | Start from your own public video; lineage with depth; prize note |
| POST | `/chains/:id/respond` · `/invite` · `/close` | session | Max depth 20, 3 answers per person, 5 invitations a day, invitee setting respected |
| GET · POST · PUT | `/me/chain-invitations` · `/chain-invitations/:id/decline` · `/me/chain-settings` | session | `everyone` / `businesses_i_follow` / `nobody` |
| GET | `/me/achievements` · `/users/:handle/achievements` · `/businesses/:id/achievements` | session · — | Computed from activity on read, stored with evidence; reputation = active points |
| GET · POST | `/admin/achievements` · `/:id/revoke` · `/:id/restore` | staff | Revoked awards aren't re-awarded automatically |
| GET | `/champions?year=&country=&category=` | — | Consented winners with delivered prizes from verified businesses; recognised sponsors |
| POST · PATCH · GET | `/businesses/:id/communities` · `/communities/:id` · `/communities[?q=&mine=]` · `/communities/:slug` | `business.profile.edit` · — | Name, description, rules, archive |
| POST | `/communities/:id/join` (`acceptRules: true`) · `/leave` | session | Banned members can't rejoin |
| GET · POST | `/communities/:id/posts` | — · member/team | Replies one level deep; `asBusiness` for the team; anti-spam limits |
| POST | `/community-posts/:id/delete` · `/moderate` | author · moderator | hide / remove / restore with reason |
| GET · POST | `/communities/:id/members[/:userId]` | moderator | mute / unmute; team only: make_moderator / make_member / ban |
| POST | `/reports` | session | `targetType: "community_post"` |

Support cases accept `link.type: "achievement"` (category account) and `"community"` (category other); both go to VYBE.

## Implemented (Expansion X5)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/businesses/:id/campaign-builder` | `campaigns.manage` | Goals with availability and the reason when unavailable, own published products/services, open competitions, targetable interests (restricted categories excluded), CPM, own past results |
| POST | `/businesses/:id/campaign-estimate` | `campaigns.manage` | Runs every server check on the draft and returns labelled estimates: impressions the budget buys (exact), audience as a range (never below 100 exactly), days it can run, taps and purchases only from the business's own history (else `null` with the reason) |
| POST | `/businesses/:id/campaigns` | `campaigns.manage` + step-up | `{ draft, confirm: { budget, currency, accepted: true }, requestId }`. The confirmed amount must match the draft; a repeated `requestId` returns the same campaign (`duplicate: true`). Stores the estimate shown. Goes to review |
| POST | `/businesses/:id/ads` | `campaigns.manage` | Unchanged; refuses `objective: "conversions"` (use the builder) |
| GET | `/businesses/:id/ads` · `/admin/ads` | team · staff | Campaigns add format, call to action, product/competition, interests, schedule, attribution window, estimate, reported purchases and value, and `metrics` (rates only above minimum volumes) |
| POST | `/ads/:id/click` | — | Returns `destination`; a viewer who was served the ad today also gets a `clickId` (`vc_…`, one per viewer, campaign and day) |
| POST | `/products/:id/outbound` | — | Accepts `adClickId`; a valid click for this business adds `vybe_adclick` to the checkout URL |
| POST | `/ads/conversions` | signed | Merchant postback, same key and HMAC-SHA256 scheme as `/affiliate/postback` (`X-Vybe-Business`, `X-Vybe-Signature`). `{ clickId, orderRef, event: purchase \| refund, amountMinor, currency, occurredAt }`. Must be in the campaign currency, after the click and within 1/7/28 days. Duplicates ignored; refunds capped at the purchase |
| GET | `/businesses/:id/conversions?days=7\|30\|90` | `analytics.view` | Reported purchases from ads and creator codes per currency, per day, and per campaign |
| POST | `/businesses/:id/live` | `campaigns.manage` | Adds `broadcastType` (general, shopping, launch, q_and_a, tutorial, behind_the_scenes, competition), `disclosures` (paid partnership + partner name, gifted products, affiliate links) and `replayEnabled`; up to 12 products. Shopping/launch need a product; competition lives need a competition |
| GET | `/live/:id` · `/live` | — | Room adds `broadcastLabel`, `pinnedProductIds`, `pins` (with price/availability disclosure), `disclosures`, `replay`; listing adds `replays` (last 30 days) |
| PUT | `/live/:id/pins` | event moderator | Up to 3 of the event's published products, in order. Pins while live are recorded with the price at that moment |
| POST · GET | `/live/:id/captions` | moderator · viewer | Host-typed captions while live (moderated, 30 a minute) |
| POST | `/live/captions/:id/remove` | moderator | |
| GET | `/live/:id/captions.vtt` | viewer | WebVTT track timed from the start of the live |
| GET | `/live/:id/health` | moderator | Provider health (the mock reports `state: "simulated"` and `null` values) plus room signals VYBE measures |
| POST | `/live/:id/products/:productId/tap` | — | Unique taps per person and product, live or replay |
| GET · PATCH | `/live/:id/replay` | viewer · `campaigns.manage` | Recording URL (mock: a business video, `simulated: true`), caption track, chat with offsets, pin timeline, disclosures; available 30 days after an ended (not stopped) event the business keeps |
| GET | `/live/:id/summary` | `analytics.view` | Duration, peak and unique viewers, chat and removed messages, captions, taps and pinned minutes per product |

## Implemented (Expansion X6)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/me/export` | signed in + step-up | JSON download (`Content-Disposition: attachment`) of every record linked to the account, as listed in `USER_DATA_MAP` (`services/api/src/modules/privacy.ts`). Secrets, hashes and encrypted fields are left out. Business CRM records about the person aren't included. 5 an hour; audit-logged |
| GET | `/me/deletion` | signed in + step-up | `{ canDelete, blockers[], kept[] }`. Blockers: platform staff, owning a business that isn't closed (with a link to Team), or a prize being delivered. `kept` lists which records stay and why |
| POST | `/me/delete` | signed in + step-up | `{ password, confirm: "DELETE" }`. Re-checks the blockers in a transaction, then: deletes or hides personal content and activity, cancels upcoming bookings, ends team memberships and creator codes, anonymizes the user row and profile, and signs out everywhere. 5 per 15 minutes; audit-logged without personal details |

Behaviour changes in X6:
- Every Challenge Chains and Communities route, reads included, answers 404 when its feature flag is off.
- For anonymous viewers, live presence and product taps store a salted hash of the IP address, never the address itself.
- `GET /health/ready` adds `checks.scheduler.lastTickSeconds`. It's reported only and never fails readiness. Metrics add `vybe_scheduler_last_tick_seconds`.

## Planned

Payouts and charging through a payment provider; push notification registration for the mobile app.
