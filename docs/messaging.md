# Notifications, inbox & broadcasts (Milestone 6)

Domain rules: [packages/domain/src/messaging.ts](../packages/domain/src/messaging.ts).

API modules:
- `services/api/src/lib/notify.ts`
- `lib/jobs.ts`
- `modules/notifications.ts`
- `modules/account.ts`
- `modules/messaging/`

Job queue design: [ADR 0002](adr/0002-job-queue.md).

## 1. Notification pipeline

Every event goes through `notify()`:

1. **One event row per user.** The `notifications` table is unique on `(user_id, dedupe_key)`, so emitting the same event twice does nothing.
2. **Category.** It comes from the type prefix (`categoryOf`):
   - `security`: new sign-in, password changed
   - `rewards`: prizes
   - `messages`: inbox replies
   - `competitions`: entry reviewed, results, service notices
   - `business`: fulfilment, inbox requests, escalations, team
   - `social`: comment replies, comments on your videos
   - `announcements`: business updates
3. **In-app channel.**
   - The event is shown unless the person turned the category off. Hidden events are still recorded (`in_app_visible = false`), so delivery logs stay complete.
   - **Security** and **in-app rewards** can't be switched off. Security email can't be switched off either.
4. **Email channel.** The delivery is queued as a job in the same transaction. It is **suppressed** if:
   - the person opted out (`preference_off`);
   - their address isn't confirmed (`email_unverified`; security notices are exempt);
   - for business updates, they haven't given marketing consent (`no_marketing_consent`).
5. **Quiet hours** (per person, in their time zone, default 22:00–08:00) delay email until the window ends. In-app notices still arrive, silently. Security notices are never delayed.
6. **Delivery log.** Every channel decision is written to `notification_deliveries`:
   - status: `queued`, `sent`, `suppressed` or `failed`;
   - plus the reason, attempt count, scheduled time and provider message id.

   People can see their own recent email log in *Settings → Notifications → Recent emails*.

**Push** isn't available yet; it arrives with the mobile app. The settings page shows it as "Soon".

> **MOCK — email:** `MemoryEmailProvider` keeps sent emails in memory and shows them at **`/dev/mail`** (development only, clearly labelled). Nothing leaves the machine. In production the API logs a loud warning until a real provider is configured (see [integrations.md](integrations.md)).

## 2. Account emails

| Flow | Rules |
|---|---|
| Email verification | Sent at sign-up. The token is single-use and lasts 48 hours. Only an HMAC of it is stored. Resend is rate-limited (3 per 15 minutes). |
| Password reset | `POST /auth/forgot-password` always returns the same 202 response, so it can't be used to find out which emails have accounts. The token is single-use and lasts 30 minutes. Resetting revokes **every** session and sends a security notice. |
| Change password | Requires the current password. Keeps this session and signs out all others. Sends a security notice. |
| New sign-in alert | Sent when someone signs in from a browser and network not seen before for that account. Not sent on the very first sign-in. |

Auth emails are sent directly rather than through the queue, so raw tokens never reach the database, not even the job table.

## 3. Broadcasts (business announcements)

**Consent basis.** There are only two audiences:
- **Subscribers:** people who tapped **Get updates** on the profile. This is separate from following; following alone never makes someone a recipient. The audience can be narrowed by country and by language (user locale).
- **Competition participants:** for *reward updates* and *service announcements* only. These count as service messages, so they don't need marketing consent, but they still honour opt-outs and blocks.

Region targeting is not available because users don't have a region field yet.

**Shown before sending** (`POST /businesses/:id/broadcasts/estimate`; counts only, never individual people):
- the segment size and how many will receive it;
- every excluded group, with its reason;
- the business's remaining send allowance;
- how quiet hours apply.

**Exclusion reasons:**
- not opted in;
- unsubscribed or blocked (the suppression list);
- **under 18**, since marketing is never sent to minors;
- broadcasts disabled in their country (`country_policies.broadcasts`);
- account restricted;
- a member of your own team;
- frequency caps (see below);
- above the unverified-business recipient cap.

**Limits** (`BROADCAST_LIMITS`):

| Limit | Value |
|---|---|
| Broadcasts per business per 24 hours | 1 |
| Broadcasts per business per 7 days | 3 (serialised with a row lock, so two editors can't both slip under it) |
| Updates per recipient from one business per 7 days | 2 |
| Updates per recipient across all businesses | the person's own weekly maximum (default 5, can be set to 0) |
| Recipients per broadcast, unverified businesses | 1,000 |

**Content.** Broadcasts go through moderation, and anything not approved is refused. Links must point to a VYBE page (they start with `/`).

**Sending:**
- A broadcast is stored with a `broadcast.send` job at its scheduled time.
- At send time the audience is **re-evaluated**, so opt-outs made after scheduling are honoured.
- Fan-out runs in batches of 200 through `notify()`, so the in-app/email preferences, quiet hours and delivery logging above all apply.
- It is resumable and idempotent (dedupe key `broadcast:<id>` per person).
- A scheduled broadcast can be cancelled until it starts.

**Measurement (aggregate only):**
- delivered, emailed, opened (first read), clicked (first link open), unsubscribed and reported;
- rates are hidden below 5 recipients;
- businesses never see who did what.

**Opting out:**
- *Stop updates* or *Report spam* on the notification. Reporting also opens a moderation case.
- The subscription toggle in settings.
- Blocking the business.
- Email links:
  - a human confirm page at `/unsubscribe`;
  - an RFC 8058 one-click `List-Unsubscribe` POST to `/api/v1/unsubscribe/one-click`, with an HMAC-signed token and no login needed.

Broadcast scheduling, cancellation and sending are recorded in the immutable audit log.

## 4. Inbox

- **People start conversations; businesses can't.** There are no unsolicited mass DMs; businesses use broadcasts to reach their audience. Each person–business pair has one thread.
- A new thread is a **request** until the team replies.
- **Who can see a conversation:** the person and the business's inbox team (`inbox.reply`: owner, admin, manager, support agent). Everyone else gets 404, and a team member without permission gets 403.
- **Spam controls:**
  - at most 10 new conversations per person per day;
  - at most 5 messages in a row before the business replies;
  - rate limits on sending.
- **Moderation:** rejected text is refused. Flagged text is **held**: the sender sees "under review" and the business never sees it.
- **Blocking (either side):**
  - stops messages both ways;
  - when the person blocks the business, they are also unsubscribed from its updates;
  - people can unblock from settings.
- **Reporting** a conversation opens a moderation case. The review queue arrives in M7.
- **Studio tools:**
  - views: new, open, assigned to me, escalated, closed, blocked;
  - assignment, limited to teammates with inbox access;
  - labels and saved replies (up to 50);
  - **escalation**, which notifies owners and admins (audited);
  - close and reopen;
  - median first-response time over 30 days, shown after 3 answered conversations.
- **Notifications** go to the other side once per unread batch, not once per message.
- **Privacy:** message contents are never written to audit logs.

## 5. Tests

`services/api/test/messaging.test.ts` (24 tests) and `packages/domain/test/messaging.test.ts` (15 tests) cover:
- preferences and locked channels;
- suppression reasons;
- queue idempotency;
- retries and permanent failure;
- quiet hours (including the security bypass);
- broadcast consent (minors, opt-out after scheduling);
- send limits and both frequency caps;
- aggregate stats;
- one-click unsubscribe and token forgery;
- service-only audiences;
- cancellation;
- inbox isolation, spam limits, notification batching, held messages, assignment, labels, escalation, saved replies and blocking;
- email verification;
- password reset (no enumeration, single use, expiry, global sign-out);
- password change;
- new sign-in alerts.
