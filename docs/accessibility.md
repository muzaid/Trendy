# Accessibility

Target: **WCAG 2.1 AA**.

## Method (Milestone 8)

1. Load each page in a browser with the demo data, signed in as the relevant role.
2. Run [axe-core](https://github.com/dequelabs/axe-core) (a dev dependency of `apps/web`) with the `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa` rules.
3. Fix every violation, then re-run.

**Result: 0 violations on every audited page.**

Pages audited:

- **Consumer**:
  - landing, log in;
  - Winners Center, competitions, discover, feed;
  - rewards, notification settings, inbox;
  - live room, business profile, ad library.
- **Studio**: overview, broadcasts, ads, inbox, competitions, fulfilment, analytics, products, stories, live.
- **Admin**: moderation, policies, appeals, fulfilment.

## Issues fixed

| Issue | Fix |
|---|---|
| Secondary grey text was below 4.5:1 on dark and on light surfaces | Grey tokens are set per surface: `body` (dark), `.theme-light` / `.surface-light` (light) and `.theme-dark` (dark panels inside light pages). |
| Success, warning, danger and info text colours were too light on white | Darker values in light scopes. |
| White text on red buttons and LIVE badges was 3.9:1 | Solid fills use `danger-600` (#c9262e). |
| Logo read as "VYBEBusiness" and logo links had no destination text | Real space in the wordmark; links say "VYBE Business — home". |
| Policy matrix toggles had labels that didn't match their visible text | Visually hidden text gives "Country, Feature: state". |
| Ad library poster links had no name | `aria-label` with the video caption. |
| Studio loading skeleton wasn't announced | `role="status"` with an accessible "Loading" label. |

## Still to check by hand

Automated tools find roughly a third of issues. Before launch:

- keyboard-only walk-through of every flow (focus order, visible focus, no traps in dialogs);
- screen reader passes with VoiceOver (iOS/macOS), TalkBack and NVDA;
- captions for business videos (upload accepts them later), and reduced-motion behaviour on the feed;
- 200% zoom and 320 px width reflow;
- the mobile app (`apps/mobile`), which hasn't been run yet.


## Expansion X1

Audited with axe (WCAG 2.1 A/AA), 0 violations after fixes:

- **Pages:** Help & support (English and Arabic, right-to-left), a support case, Studio → Support cases and a case, Studio → Verification, a service product page, and the admin support queue, case, verification and feature flags pages.
- **Fixed:** the "Verified" pill's contrast was 4.34:1, so its background is lighter.
- **Right-to-left:** layout classes are logical (start/end), arrow icons mirror, and toggle knobs slide the right way.
- **Still to check by hand:** a screen reader in Arabic and Urdu, and number formatting preferences (Western digits are used everywhere for now).


## Expansion X2

Audited with axe (WCAG 2.1 A/AA), 0 violations after fixes:

- **Pages:**
  - Studio: Bookings (requests, hours & services), Customers, Loyalty, Growth Score, Passport & reviews;
  - customer: the service booking picker, My bookings, a booking, Loyalty cards;
  - business profile: About (Passport and loyalty card) and Reviews.
- **Fixed:**
  - Status badges (verified, pending, declined) used light backgrounds even on dark pages, so the verified badge was only 2.16:1. They now use tints that work on both.
  - The stories rail buttons' accessible name didn't include their visible text.
- **Keyboard:** the slot picker and star ratings use radio groups.


## Expansion X3

Audited with axe (WCAG 2.1 A/AA), 0 violations on every page:

- **Discovery:** Trend Radar, Near you, the creator directory and a creator profile, the feed's "About this video" sheet, and Your feed settings.
- **Creator side:** Creator hub (profile, briefs, affiliate), and Earnings.
- **Studio:** Creators (briefs and a collaboration) and Affiliates.

The slot, star, day and category pickers use radio groups or pressed buttons with visible focus.


## Expansion X4

Audited with axe (WCAG 2.1 A/AA), 0 violations after fixes:

- **Consumer:** Communities (list and a community as a moderator), Challenge Chains (list and a chain), Global Champions, Achievements, Judging, My entries, Prize Vault, and a competition page.
- **Studio:** Communities, competition operations (expert panel, disqualify), and the builder's judging step (hybrid and objective).
- **Admin:** Votes & appeals, Achievements.

Fixed during the audit: an entry thumbnail link without a name (My entries), the competition status badge contrast in Studio, and the "Under review" pill contrast in the Prize Vault. Vote buttons' accessible names start with their visible text.

## Expansion X5

Audited with axe (WCAG 2.1 A/AA), 0 violations after fixes:

- **Studio:** Ads, the campaign builder (first step and the review step with estimates), Conversions, Live events, and the live control room (live and after the event).
- **Consumer:** the For You feed with a sponsored video, a live room (viewer, with captions), an ended room, a replay, and the Live listing.
- **Admin:** Ads review.

Fixed during the audit:
- the live status badge's contrast in the control room;
- the live room's CC button name didn't include its visible text;
- the feed's Share button name didn't include its visible count, and the Like, Comments and Save names used the full number instead of the shortened one shown (older);
- the Ads review thumbnail link had no name (older).

The replay offers the caption file as a WebVTT download. On the mock provider the replay can't be timed to the live, so captions aren't overlaid on the simulated video.


## Expansion X6

The audit is now **automated and runs in CI**, so new pages can't regress silently:
- **axe sweep** (`apps/web/e2e/x6.spec.ts`): the WCAG 2.1 A/AA rules run on **62 pages**:
  - 17 public pages;
  - 14 signed-in consumer pages;
  - 23 Studio pages;
  - 8 admin pages.

  Any violation fails the build.
- **Phone reflow** (`apps/web/e2e/mobile.spec.ts`, Pixel 7 at 412 px): **35 pages** (21 shopper and 14 Studio) must not scroll sideways.

**Result: 0 violations and no sideways scrolling, after these fixes:**

| Issue | Fix |
|---|---|
| Studio → Analytics: thumbnail links for top videos and products had no name | `aria-label` "Open video: …" / "Open product: …" |
| Studio → Inbox: the view switcher used `role="tablist"` with links and a button inside (invalid ARIA) | Navigation with `aria-current="page"`, since each view is its own URL; the Saved replies button sits outside it |
| Discover on a phone: business cards were 19 px too wide (long names didn't truncate in a grid with auto-sized columns) | `grid-cols-1` with `min-w-0` items |
| Studio → Products on a phone: the page scrolled 218 px sideways. The table's visually hidden "Actions" header escaped its scroll container. | Table scroll containers are `relative`, so hidden labels stay inside them (5 tables) |
| Found on CI (Linux Chromium draws text slightly wider): the example request blocks in Studio → Affiliates and Conversions scroll sideways but couldn't be reached by keyboard | The blocks take keyboard focus and have a label |
| Found on CI: the Studio overview was 3 px too wide on a phone. The page header's action buttons couldn't wrap. | The header actions wrap. A check at 396 px and 360 px then found three more near-misses (Competitions, Studio Team, Studio Analytics) with the same cause as Discover. |
| Same cause in many places: grids that set column counts only at larger widths let long content widen the single phone column | `grid-cols-1` (columns that can shrink) added to 126 such grids in 74 files. All 36 checked pages have no sideways scrolling at 360 px. |

New in X6: Settings → Your data. It uses labelled fields, and the delete button stays disabled until the password is entered and DELETE is typed. Blockers are listed in a warning alert with links.

**Still to check by hand before launch** (unchanged): a keyboard-only walk-through, screen readers (VoiceOver, TalkBack, NVDA; Arabic and Urdu too), 200% zoom and 320 px reflow, reduced motion, and the mobile app.
