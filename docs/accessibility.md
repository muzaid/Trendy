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
