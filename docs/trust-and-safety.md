# Trust & Safety, policy engine, MFA, stories, live and ads (Milestone 7)

Domain rules: [packages/domain/src/trust.ts](../packages/domain/src/trust.ts).

API:
- [modules/trust/](../services/api/src/modules/trust/)
- `modules/mfa.ts`
- `modules/stories.ts`
- `modules/live.ts`
- `modules/ads.ts`
- `lib/guards.ts`
- `lib/policy.ts`
- `lib/totp.ts`

## 1. Report → decision flow

1. **Intake.** Reports come in through `POST /reports`, on any of these target types:
   - video, comment, business, user;
   - story, live event, live chat message;
   - ad.

   Automated flags are created by:
   - the mock moderation adapter (captions, comments, held inbox messages, live chat);
   - broadcasts that people report.
2. **Queue.** `GET /admin/moderation` is staff-only; everyone else gets 404.
   - Cases are grouped per target, so ten reports about one video are one item.
   - Each item shows a staff-only preview of the content, the reasons, the report count, reporter notes, and the owner's active violations.
   - Items are ordered by **priority** (`casePriority`): child safety first, then violence, fraud and harassment, and so on. More reports add weight.
3. **Decision.** `POST /admin/moderation/decide` takes:
   - **action**: dismiss, approve, remove, restrict or suspend the account, restrict or suspend the business; only the actions valid for that target type are accepted (`ACTIONS_FOR`);
   - **policy**: which policy was broken;
   - **note**: an explanation, which is shown to the person affected.

   The action is enforced immediately:
   - removed videos disappear from every feed and page;
   - suspended accounts are signed out;
   - restricted accounts can't post, comment or message;
   - restricted or suspended businesses drop out of public surfaces and can't broadcast, advertise or go live.
4. **Record.** An immutable `enforcement_actions` row is written; a reversal is recorded on the row, never deleted. Then:
   - an audit log entry (`moderation.<action>`) is written;
   - all open cases for that target are closed and linked to the decision;
   - the owner gets a **security** notification, which can't be switched off. It says what happened, why, and how to appeal.
   - Reporters are told their report was reviewed, but not the outcome.
5. **Repeat offenders.** Removals and restrictions are strikes. Over a rolling 90 days:
   - **3 active strikes** restrict the account or business;
   - **5** suspend it.

   Escalations are recorded as *automatic* enforcement actions and can be appealed too.

## 2. Appeals

- People see every decision about them, and about businesses they own or administer, at **`/me/appeals`**, along with their strike count.
- They can appeal each decision **once, within 30 days** (`canAppeal`).
- **A different moderator must review the appeal.** The person who made the decision gets a 409 if they try.
- *Overturn* reverses exactly what the action did:
  - the content is restored;
  - the account or business is reactivated, if the status is still the one the action set;
  - a removed ad comes back as *paused*;
  - the strike no longer counts.
- *Uphold* keeps the decision.
- Both outcomes are audited, and the appellant is notified with the reviewer's note.

## 3. Business verification

- Businesses request verification from the Studio Ads page or the overview checklist.
- Staff review requests at `/admin/verification` and verify or reject them with a note. The decision is audited and the owner is notified.
- **Verified means identity checked, not endorsed.**
- Verification is required to advertise.
- An automated KYB/document-check provider isn't connected. Review is manual and labelled as such.

## 4. Country policy engine

- `country_policies` rows are **versioned**. A change adds version *n+1*, with a required reason; nothing is overwritten.
- `evaluatePolicy` uses the latest version that is in effect and applies the feature's age rule. Features that aren't configured are denied by default.
- Features covered:
  - accounts;
  - competitions, random-draw competitions, purchase-linked entry;
  - broadcasts;
  - **stories**, **live** (minimum age) and **ads** (18+).
- **Who can change policy:** viewing and history are open to all staff (`/admin/policies`); changes are **admin-only**, and every change is audited.
- **Enforced at:**
  - stories posting and the stories rail;
  - live scheduling, going live, and viewing;
  - ad creation (target countries) and ad serving;
  - plus the existing competition and broadcast checks.

## 5. Two-step verification (TOTP) and step-up

- **Algorithm:** RFC 6238 TOTP (SHA-1, 30 s, 6 digits), which works with any authenticator app.
- **Secrets:** stored AES-GCM encrypted (`FULFILLMENT_DATA_KEY`).
- **Replay protection:** a code's time step is stored and must increase.
- **Recovery codes:** 8, shown once, stored hashed, each usable once.
- **Login:** accounts with MFA get a 5-minute single-use challenge instead of a session (`POST /auth/mfa`). Five wrong codes burn the challenge.
- **Staff:** when `REQUIRE_STAFF_MFA` is on (the default in production), admin tools need an authenticator plus a code entered on this session within 12 hours. Staff can't turn MFA off. It defaults to off in development and tests so the demo staff accounts work; the admin header says so.
- **Step-up for sensitive business actions.** If the person has MFA, these need a code entered in the last 30 minutes (`requireStepUp`):
  - finalising competition results;
  - sending broadcasts;
  - changing or removing team members;
  - submitting ads.

  The web app shows a global code prompt, then the person retries the action.
- Turning MFA on or off sends a security notification and is audited.

## 6. Stories

- **Posting:** 24-hour image or video stories, posted by team members with `content.publish` and moderated.
- **Stickers:**
  - one of the business's own live products;
  - one of its published competitions;
  - a VYBE link (internal paths only).
- **Where they appear:** a rail on Discover and on the business profile. Unseen stories come first, then businesses you follow.
- **Views** are counted once per signed-in viewer and shown in Studio.
- **Reporting and moderation:** stories can be reported, and moderation can remove them.

## 7. Live (provider adapter)

- **Provider:** `LiveProvider` interface. **`MockLiveProvider`** is a mock: nothing is ingested. "Playback" loops one of the business's published videos, and the room says **"Simulated stream (mock provider)"**.
- **Ingest:** the server URL and stream key are shown once when going live and never stored.
- **Lifecycle:** `scheduled → live → ended | stopped`, or `scheduled → cancelled`. When an event goes live, people who opted in to the business's updates are notified.
- **Safety:**
  - 18+ events need a signed-in adult;
  - the country's live policy and age rule apply;
  - chat:
    - slow mode (0, 5, 15, 30 or 60 s; moderators are exempt);
    - a whole-word keyword filter;
    - content moderation;
    - per-user timeouts, which also remove that person's last 5 minutes of messages;
    - message removal and reporting.
  - **Emergency stop:** the business's moderators or VYBE staff can stop the stream; it's audited and can't be restarted.
- **Presence:** viewer heartbeats give a live viewer count and record the peak.
- **Polling:** chat refreshes every 3 s. A WebSocket transport is a later upgrade.

## 8. Ads v1

- **Who can advertise:**
  - verified, active businesses;
  - not in restricted categories;
  - only to countries where the `ads` policy is on;
  - promoting one of their own published, approved, public videos.
- **Audience:** minimum age 18+, never under-18s, and never shown to anonymous viewers (age unknown).
- **Lifecycle:** `in_review → active → paused | completed`, or rejected. Staff review at `/admin/ads`; rejection needs a note.
- **Delivery:**
  - at most **one clearly labelled "Sponsored" item per For You page**, in slot 5;
  - **frequency cap:** 3 per person per campaign per day;
  - **even pacing:** daily budget = total ÷ days;
  - stops at the budget or the end date;
  - never shown to the advertiser's own team.
- **Counting:** an impression is counted when the ad is served (v1). Clicks are counted once per person per day.
- **Pricing:** a fixed platform CPM per currency (`AD_CPM_MINOR`). Auctions and bidding come later.
- **Billing is mocked:** spend is calculated and shown, but no charges are made (Milestone 8).
- **Transparency:** a public **ad library** at `/ads/library` lists the advertiser, creative, dates, countries, minimum age, goal and impression range for the last year. It contains no viewer data.

## 9. Tests

- `services/api/test/trust.test.ts` (14 tests) covers:
  - report → prioritised queue → validated decision → enforced, audited, explained and appealable;
  - automatic escalation on repeat offences;
  - appeals: reviewer separation, overturn restores content and strike count, one appeal only;
  - versioned, admin-only policy enforced immediately;
  - MFA: enrolment, login challenge, replay rejection, single-use recovery codes, staff gate, no disabling for staff;
  - step-up;
  - stories: stickers, rail, unique views, expiry;
  - live: 18+ gate, slow mode, keyword filter, timeouts, staff emergency stop;
  - ads: verification gate, review, labelled delivery, minors and country excluded, frequency cap, budget exhaustion, library.
- `packages/domain/test/trust.test.ts` (10 tests) covers priority, strikes, the appeal window, policy evaluation, live transitions, the keyword filter, ad validation and pacing, and story stickers.
