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

## Planned

Follows the Build Brief §6 and §16.4: campaigns/competitions/entries/results/rewards (M4), reports & admin moderation (M7).
