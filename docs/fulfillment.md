# Prize fulfilment & Winners Center (Milestone 5)

Every prize a sponsor promises is tracked from **reservation** (at launch) to **delivery evidence** (after the winner claims), with a public status that is derived from verified events, never from a sponsor's say-so alone.

Domain rules live in [packages/domain/src/fulfillment.ts](../packages/domain/src/fulfillment.ts). The API is in [services/api/src/modules/fulfillment/](../services/api/src/modules/fulfillment/). Public listings are in [services/api/src/modules/winners.ts](../services/api/src/modules/winners.ts).

## 1. Reservation and the obligations ledger

When a competition is published (directly, or when staff approve it), `createReservations` writes:

- one `prize_reservations` row per prize (quantity reserved, assurance type and status, who verified it);
- one `reward_liability_ledger` row per prize, plus one for the participant reward (reserved = cap).

The ledger has a database check constraint, `issued_quantity <= reserved_quantity`. `issueCase` increments `issued` with a guarded `UPDATE … WHERE issued < reserved`. So a prize can never be issued to more winners than its quantity, even if application code were bypassed. Expiry moves one unit from `issued` to `expired`. The first delivery increments `fulfilled`.

The Studio shows the ledger under **Prize fulfillment**. Columns are reserved, issued, fulfilled and expired, plus outstanding value.

## 2. Cases and the state machine

`finalize` calls `issueAllCases`, which creates one `fulfillment_cases` row per award. It is idempotent: `award_id` is unique, and re-running returns the existing case.

```
claim_pending ─claim(winner)→ claimed ─prepare(sponsor)→ preparing
   │                            │  └─ship / issue_code / mark_delivered(sponsor)─┐
   └─expire(system)→ expired    └──────────────────────────────────────────────┤
                                                                                ▼
                          shipped ─carrier_delivered(provider)→ delivered ─confirm_receipt(winner)→ closed
                                                                     └─auto_close(system, 14 days)→ closed
any of claimed…closed ─dispute(winner)→ disputed ─resolve(staff)→ closed | preparing | cancelled
```

- `canAct(action, status, actor)` is the single source of truth. Every transition goes through `transition()`, which:
  - checks the actor;
  - applies an optimistic `WHERE status = <expected>` guard, so concurrent or replayed requests can't double-apply a step;
  - appends a `fulfillment_events` row recording type, actor, from/to status, safe metadata and any evidence image.
- **Disputes can only be resolved by VYBE staff.** While a case is disputed:
  - the sponsor can add a response (with evidence), but `mark_delivered`, `confirm_receipt` and `auto_close` are all refused;
  - a sponsor self-report can never erase a dispute.
- **Evidence levels:** `sponsor_reported` < `provider_confirmed` (carrier webhook) / `winner_confirmed` / `platform_reviewed` (staff). Marking delivered requires an image the sponsor team uploaded.

### Public labels

`publicLabel(status, evidence, method)` returns one of:

- Winner announced
- Prize reserved
- Delivery in progress
- Delivered (verified)
- **Delivered (sponsor-reported)**
- Redeemed (verified)
- Under review
- Unclaimed
- Cancelled

A delivery is "verified" only with carrier, winner or staff evidence.

## 3. Claims

`POST /fulfillment/:id/claim` (winner only):

- requires `confirmEligible: true`;
- **re-checks eligibility** (age, country, affiliation) against the published rules;
- enforces the claim deadline and the prize's ship-to countries.

Shipping addresses, delivery emails and codes are stored **AES-256-GCM encrypted** in `fulfillment_private`. The key is `FULFILLMENT_DATA_KEY`, which is required in production. Only the sponsor's fulfilment team (`fulfillment.manage`) can read them. Every view of an address writes a `fulfillment.claim_data_viewed` audit entry, and so does a CSV manifest export. Codes are shown only to the winner. Private claim data is purged 30 days after a case closes, expires or is cancelled.

Cash payouts need a payment provider, which is not connected. Payout prizes show that, and they can't be claimed in-app.

## 4. Expiry and alternates

The background job `tickFulfillment` runs every 60 seconds alongside the competition clock. It is idempotent and safe to run concurrently because it uses a row lock on the competition.

1. **Expire** unclaimed cases past their deadline. Each expired award passes to the **next eligible entrant**:
   - prizes follow the published ranking (`competition_results.rank`);
   - participant rewards follow submission order;
   - anyone already awarded that kind, or who no longer meets the rules, is skipped.

   The new case has `replaces_case_id` set. If nobody qualifies, a `no_alternate` event is recorded.
2. **Remind** winners 48 hours before a claim deadline.
3. **Overdue** detection:
   - `claimed`/`preparing` cases are overdue once past `due_at`;
   - `shipped` cases get a 14-day transit grace period.

   Each overdue case sets `overdue_since` once and notifies the sponsor team, VYBE operations and the winner. Notifications use dedupe keys, so a re-run never duplicates them.
4. **Auto-close** delivered cases after the 14-day dispute window.
5. **Purge** private claim data after retention.
6. **Escalation policy** (`shouldFreeze`): **2+ unresolved overdue prizes** or **2+ disputes upheld against the sponsor in 90 days** freezes the business's *new* competitions.
   - Create and submit return 403, with the reason.
   - Running competitions and deliveries continue.
   - Staff can lift a freeze with a note (audited).

## 5. Carrier evidence (webhook)

`POST /webhooks/carrier` accepts `{ eventId, trackingNumber, status, occurredAt }`:

- It must be signed: `X-Vybe-Signature` carries a hex HMAC-SHA256 of the **raw body** using `CARRIER_WEBHOOK_SECRET`, which is required in production.
- `carrier_events.event_id` is the primary key, so replayed events return `{ duplicate: true }` and change nothing.
- A `delivered` scan moves a shipped case to `delivered` with `provider_confirmed` evidence.

> **MOCK — development only:** no real carrier is connected. In development, the Studio case sheet shows a clearly labelled "Mock carrier" panel. It calls `POST /dev/carrier/:id/simulate`, which feeds a simulated scan through the same processing code. That route does not exist when `NODE_ENV=production`.

## 6. Winners & Rewards Center

`GET /winners` lists winner publications. One is created per prize award, and its consent is copied from the entry's public-consent choice.

**Privacy rules:**

- **Consent-only.** Non-consenting winners never appear in any view, in stats or in search (`q`).
- **The winner chooses the location level** (`none | country | region`) and whether to show the winning video's thumbnail. They do this from **My rewards → Winners Center privacy** (`PATCH /me/winner-publications/:id`).
  - "None" winners appear worldwide with no location and are excluded from country and region views.
  - Region views include only region-level winners.
- Expired or cancelled awards are never listed. Video thumbnails show only when the winner allowed it **and** the video is still public and approved.

**Filters** (all in the URL, so views can be shared):

- scope: worldwide, country or region;
- category (the sponsor's category);
- period: today, 7 days, 30 days, this round (14 days) or all time;
- placing;
- delivery status: verified or in progress.

Results use keyset pagination on `(publication_start, id)`. `GET /winners/stats` returns totals, verified deliveries, the top countries and categories, and an 8-week trend.

**Sponsor reliability** appears on public business profiles as "% of prizes delivered on time". It only appears once at least 3 prizes have come due (see `reliability()`).

## 7. Notifications

In-app only. The `notifications` table is unique on `(user_id, dedupe_key)`.

- Endpoints:
  - `GET /me/notifications`
  - `GET /me/notifications/unread-count`
  - `POST /me/notifications/:id/read`
  - `POST /me/notifications/read-all`
- A bell in the consumer header and the Studio sidebar shows the unread count.
- Email and push delivery, with preferences, arrive in M6.

## 8. Tests (brief §16.5)

| # | Requirement | Where |
|---|---|---|
| 1 | Publication blocked without complete prize terms, assurance or reward funding | `services/api/test/competitions.test.ts` |
| 2 | A prize can't be reserved/issued beyond its quantity (app guard **and** DB constraint) | `fulfillment.test.ts` › §16.5-2 |
| 3 | Claim expiry passes the prize to the next eligible entrant, exactly once | `fulfillment.test.ts` › §16.5-3 |
| 4 | Duplicate jobs or webhooks can't issue duplicate cases, rewards, events or ledger counts | `fulfillment.test.ts` › §16.5-4 |
| 5 | Delivery steps need the right actor and required evidence | `fulfillment.test.ts` › §16.5-5; `packages/domain/test/fulfillment.test.ts` |
| 6 | Winner consent and location level enforced in worldwide, country and region views and in search | `fulfillment.test.ts` › §16.5-6 |
| 7 | A disputed delivery stays open until staff review; a sponsor self-report can't erase it | `fulfillment.test.ts` › §16.5-7 |
| 8 | Overdue prizes notify the sponsor, operations and the winner, show on the dashboard, and freeze new competitions | `fulfillment.test.ts` › §16.5-8 |

## 9. Seed

Every published competition has reservations and ledger rows. **Trail Story Challenge** (finalized) has a case in each state:

| Case | State |
|---|---|
| 1st place | closed, carrier-confirmed then winner-confirmed |
| 2nd place | shipped, with tracking (try the mock carrier) |
| 3rd place | waiting for the winner (`ben@example.com`) to claim |
| Participant rewards | code issued (sponsor-reported), disputed (for the staff queue), overdue (Northwind's dashboard), and unclaimed |
