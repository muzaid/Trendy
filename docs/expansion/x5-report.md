# Expansion X5 — commerce, ads and live: milestone report

Date: 1 December 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md).

Approved defaults applied:
- no payment provider is connected, so ad spend is recorded on Billing statements and not charged;
- purchases are only what a store reports through a signed postback (the X3 attribution model); VYBE never infers sales;
- live video stays on the clearly labelled mock provider.

## Completed

| # | Feature | Status |
|---|---|---|
| 18 | Smart Campaign Builder | Complete and tested (charging needs a payment provider) |
| 15 | Live Shopping and Broadcasts | Complete and tested (video simulated until a provider is connected) |
| — | Conversion analytics | Complete and tested (Studio → Conversions) |

### What people can do now

- **Businesses (ads):**
  - create a campaign in five steps: goal, creative and button, audience, budget and schedule, review and launch;
  - choose from five goals: video views, profile visits, product page visits, competition entries, or purchases. A goal that can't work yet (for example, purchases without a postback key) is shown with the reason;
  - choose a video or a video with a product card, and a button that fits the goal (“Shop now”, “Book now” only for services, and so on);
  - target countries, a minimum age (never under 18), and up to five interests that people picked for themselves. Sensitive categories can't be targeted;
  - run any time, or only on chosen days and hours in a chosen time zone. The budget is spread over the days the campaign can actually run;
  - see a live preview, and labelled estimates (“Estimate, not a guarantee”):
    - the impressions the budget buys (exact arithmetic);
    - the matching audience as a range;
    - taps and purchases only from their own past results (otherwise “No estimate” and why);
    - a warning when the audience is too small to spend the budget;
  - confirm the exact budget before anything is submitted. A double-submit creates one campaign;
  - see reported purchases, value, cost per purchase and purchase rate per campaign, and a Conversions report covering ads and creator codes per currency and per day.
- **Shoppers:**
  - sponsored videos have a button that opens the product, competition or business page on VYBE;
  - a tap followed by a checkout carries a click id to the store, so the purchase can be reported back.
- **Stores:**
  - report purchases and refunds to `POST /ads/conversions`, signed with the same postback key as creator codes;
  - only purchases in the campaign currency, after the tap and inside the 1-, 7- or 28-day window count. Duplicates are ignored, and refunds can't exceed the purchase.
- **Businesses (live):**
  - choose a broadcast type (live shopping, product launch, Q&A, tutorial, behind the scenes, competition, general);
  - declare a paid partnership (with the partner's name), gifted products or commission links;
  - feature up to 12 products and pin up to three at once, in order;
  - type captions during the live;
  - watch stream health in a control room, and see an after-event summary (viewers, chat, captions, product taps, pinned minutes);
  - keep or hide a 30-day replay.
- **Viewers:**
  - each pinned product shows “Sold by …”, the price (and the price when it was pinned, if it changed since), and whether it's unavailable;
  - captions appear on the stream with a CC toggle;
  - the room shows the disclosures;
  - after the live, they can watch the replay with chat, the pin timeline and the caption file.
- **VYBE staff:** the ad review queue shows the format, button, destination link, interests and schedule.

## Files and modules

- **Domain:** new `commerce-live.ts`:
  - goals, calls to action and formats;
  - schedule schema and time-zone checks (`inSchedule`, `activeDays`, `scheduledDailyBudget`);
  - draft and launch schemas;
  - `campaignEstimate`, `audienceRange`, `campaignMetrics`, the conversion schema and window check;
  - live broadcast types and disclosures, pin and caption schemas, `pinDisclosure`, `replayAvailable`, `captionsToVtt`.

  Also: `trust.ts` (the `conversions` objective) and `foundations.ts` (flags `smart_campaigns`, `conversion_tracking`, `live_shopping`).
- **Database:**
  - `schema.ts`: 5 tables and 18 columns;
  - `migrations/0011_x5_commerce_live.sql`;
  - `seed-x5.ts`: one ended live shopping event with its replay, and one builder campaign in review.
- **API:**
  - new `campaigns.ts` (builder, estimate, launch, signed conversions, conversions report);
  - new `live-shopping.ts` (pins, captions, health, taps, replay, summary);
  - new `lib/live-access.ts` (shared event access and pin recording).

  Changed:
  - `ads.ts`: interest and schedule targeting, pacing, click ids, destinations;
  - `feed.ts`: the sponsored button;
  - catalog outbound (`vybe_adclick`);
  - `live.ts`: v2 scheduling, pins in the room, replays in the listing;
  - live provider: `health`, `recordingUrl`.
- **Web:**
  - Studio:
    - campaign builder (`/studio/[id]/ads/new`);
    - Ads list (new details and results);
    - Conversions (`/studio/[id]/conversions`, plus a sidebar item);
    - Live (new scheduling fields);
    - the live control room (`/studio/[id]/live/[eventId]`).
  - Consumer:
    - the sponsored button in the feed;
    - the click id passed to checkout;
    - the live room (pins with disclosures, captions, disclosures, replay link);
    - Replay (`/live/[id]/replay`);
    - Replays on `/live`.
  - Admin: the Ads review details.
- **Tests:** `packages/domain/test/commerce-live.test.ts`, `services/api/test/x5.test.ts`, `apps/web/e2e/x5.spec.ts`.

## Database changes

Migration `0011_x5_commerce_live` is additive. It sets `replay_enabled = false` on live events that already exist, because they were never offered the choice; only events scheduled from now on default to keeping a replay. Rollback is in [rollback-0011.sql](rollback-0011.sql). I tested it on a fresh database: the X5 tables and columns are removed, earlier tables remain, and the migration can be re-applied.

## Tests

| Suite | Result |
|---|---|
| Domain | 150 passed (12 new) |
| API | 253 passed (13 new in `x5.test.ts`) |
| End-to-end (Playwright, production build) | 20 passed (3 new), in 4 full runs |
| Accessibility (axe) | 0 violations on 16 audited pages, after 4 fixes |
| Typecheck | Clean |

Notable API tests:
- goals report availability honestly;
- every rule is checked on the server: the button must fit the goal, a postback key is needed for purchases, restricted interests are refused, the competition must be open, the minimum budget applies, a schedule with no hours is refused, and products can't be advertised where they don't ship;
- estimates are labelled, with no taps estimate without history;
- launch needs a matching confirmation and is idempotent; the estimate and an audit entry are stored; the old form refuses purchase campaigns;
- interest targeting and schedules control delivery; the sponsored item carries its button and destination;
- only viewers who were served the ad get a click id, which reaches the checkout URL;
- signed postbacks: bad signatures, the wrong business, the wrong currency, before the click and outside the window are all refused; duplicates are ignored; a refund is capped at the purchase;
- the conversions report shows reported numbers only and holds back rates at low volume;
- live: broadcast-type and disclosure rules; three pins at most, only the event's products, only moderators; the price-change disclosure; moderated captions; health with no invented numbers; unique taps; the replay with captions (WebVTT), chat and closed pins; the summary; hiding a replay.

## Bugs found and fixed

- **Ads for products that don't ship there:** the builder allowed a product ad to target countries the product doesn't deliver to. It's now refused on the server, with the countries named.
- **Replays nobody agreed to:** the new replay setting defaulted to on, so live events from before X5 would suddenly have had public replays. Fixed in the migration and the seed.
- **Pin control overwriting pins:** the live room's single “Pinned product” menu would have replaced all three pins. With live shopping on, it now points to the control room.
- **Rate limit in end-to-end tests:** with 20 tests, the test API exceeded its global limit of 600 requests a minute, because every page request reaches the API from one address. The test server's limit is raised in `playwright.config.ts`; production defaults are unchanged.
- **Accessibility:**
  - the control room's status badge contrast was 4.35:1;
  - the CC button's name was missing its visible text;
  - the feed's action buttons' names didn't match the shortened counts they show (older);
  - the Ads review thumbnail link had no name (older).

## Known limits

- **No charging:** ad spend is recorded on Billing statements and never charged until a payment provider is connected.
- **Purchases need the store's integration:** with no signed postback, a purchase campaign shows taps but no purchases. That is by design.
- **Fixed pricing:** a fixed CPM per currency; there is no auction or bidding.
- **Estimates are simple:** impressions are arithmetic; the audience counts accounts today; taps and purchases use only the business's own history.
- **Interests are self-chosen only:** there is no inferred-interest targeting.
- **Simulated live video:** the mock provider ingests and records nothing:
  - health shows “Simulated (not measured)”;
  - the replay plays a business video, labelled “Simulated replay”, so captions and pins can't be timed to it. The caption file is downloadable, and the pin times are listed.
- **Captions are typed by the host's team;** automatic captions need a provider.
- **Polling, not live updates:** chat, captions and health refresh by polling every 3–10 seconds.
- **Language:** new pages are English; the Studio sidebar entry is translated.

## External services still needed

- **Live video provider** (Mux, Amazon IVS or Cloudflare Stream): real ingest, health numbers, recordings and automatic captions. Only the adapter needs implementing.
- **Payment provider** (e.g. Stripe): to charge ad spend.
- **Store integrations** (Shopify or WooCommerce apps): to send postbacks without custom work.
- **Plus everything listed for X1–X4:** payouts, translation, KYB, SMS, calendar OAuth.

## Security and privacy

- **Server-side checks:** every campaign rule is enforced on the server, with step-up for launch and an audit entry with the confirmed budget.
- **No small-number data:**
  - audience counts are ranges and never show fewer than 100 exactly;
  - rates appear only above 100 impressions or 20 taps;
  - targeting uses only interests people chose, never sensitive categories, never under-18s.
- **Click ids:** issued only to signed-in viewers who were actually served the ad, one per day per campaign, and kept in the browser session only.
- **Conversions:** must be HMAC-signed with the business's own key; the click must belong to that business; strict window and currency checks; idempotent; refunds capped.
- **Live:**
  - disclosures are shown to viewers;
  - prices are disclosed as “when pinned” versus now;
  - captions go through moderation;
  - stopped streams never get a replay;
  - replays respect the business's choice and end after 30 days.

## Next milestone

**X6 — launch readiness** (per the plan), after your approval.
