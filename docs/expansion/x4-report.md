# Expansion X4 — competitions & community: milestone report

Date: 1 December 2026. Plan: [m0-assessment.md](m0-assessment.md). Progress: [checklist.md](checklist.md).

Approved defaults applied:
- public voting only for verified accounts, with caps and staff review, and preferably hybrid with a jury;
- money is recorded, not paid (no payment provider is connected);
- disputes and appeals go through the Support Center.

## Completed

| # | Feature | Status |
|---|---|---|
| 10 | Expanded Competition Formats | Complete and tested |
| 12 | Challenge Chains | Complete and tested |
| 13 | Achievements and Reputation | Complete and tested |
| 9 | VYBE Global Champions | Complete and tested |
| 11 | Prize Vault | Complete and tested (cash payouts blocked) |
| 14 | Business Communities | Complete and tested |

### What people can do now

- **Businesses:**
  - choose public vote, jury + public vote (jury carries at least 50%), or an objective challenge, alongside jury, engagement and random draw;
  - set voting caps and minimum account age, the measured result and the evidence entrants must give;
  - invite outside expert judges by handle, optionally letting only the panel score;
  - verify or reject each claimed objective result;
  - disqualify an entry, naming the rule and explaining why;
  - run communities with their own rules, appoint member moderators, hide/remove posts, mute and ban.
- **Entrants and voters:**
  - vote for entries (verified email, account old enough, one vote per entry, a daily cap; counts hidden until results);
  - enter objective challenges with a claimed result and evidence;
  - appeal a disqualification within 7 days; VYBE, not the business, decides;
  - see who issued each prize, contact them, read the exact rules version, get help, and claim cash prizes (recorded in Earnings);
  - start and answer challenge chains, invite others, and choose who may invite them;
  - see achievements, how each is earned, and their reputation level;
  - join communities after accepting the rules, post, reply and report.
- **Expert judges:** accept the invitation, declare conflicts of interest, then score — never on conflicted entries.
- **VYBE staff:** review flagged voting (void votes with a reason, record the review), decide disqualification appeals, revoke or restore achievements.
- **Everyone:** the Global Champions page lists winners who agreed to be named and whose prizes were delivered, from verified businesses, plus recognised sponsors.

## Files and modules

- **Domain:**
  - `competition.ts`: new judging methods and labels, `judgingConfigSchema`, launch checks for weights and objective setup, `judgingRulesText`, `tieRuleText`, `hybridScore`, `objectiveScore`, `voterCheck`, `voteIntegrity`, judge/objective/disqualification/appeal schemas; `rankEntries` gains a published secondary tie-break.
  - New `community.ts`: chain rules and invitation check, achievements and reputation, champion titles, community schemas and anti-spam `postCheck`.
  - `foundations.ts` (6 flags, support links `achievement` and `community`), `trust.ts` and `content.ts` (`community_post` reports).
- **Database:** `schema.ts` (10 tables, 12 columns), `migrations/0010_x4_competitions_community.sql`, `seed-x4.ts` (2 communities, 1 chain).
- **API:**
  - new modules: `competitions/formats.ts` (votes, panels, objective verification, disqualification and appeals), `community.ts` (chains, communities), `achievements.ts` (achievements, champions);
  - new `lib/support-cases.ts` (platform cases for appeals);
  - changed: competition service (finalise for the new methods, counted scores, vote tally), competition routes (objective entries, panel scoring, review details), fulfillment (cash prizes in Earnings, cash claims), support and trust (new link and report targets).
- **Web:**
  - consumer: competition page (method explanation, tie rule, voting gallery), entry form (objective result), My entries (disqualification and appeal), Prize Vault, `/me/judging` (+ scoring page), `/me/achievements`, `/chains` (+ detail), `/champions`, `/communities` (+ community board);
  - Studio: builder judging step, operations (votes, expert panel, disqualify, verify), Communities;
  - admin: Votes & appeals, Achievements;
  - navigation: Studio sidebar, Discover, profile hub, Competitions.
- **Tests:** `services/api/test/x4.test.ts`, `packages/domain/test/community.test.ts`, `apps/web/e2e/x4.spec.ts`.

## Database changes

Migration `0010_x4_competitions_community` is additive. Rollback is in [rollback-0010.sql](rollback-0010.sql). Cash prizes use the existing `creator_earnings` ledger with kind `competition_prize`.

## Tests

| Suite | Result |
|---|---|
| Domain | 138 passed (9 new) |
| API | 240 passed (20 new in `x4.test.ts`) |
| End-to-end (Playwright, production build) | 17 passed (4 new) |
| Accessibility (axe) | 0 violations on 17 audited pages, after 3 fixes |
| Typecheck | Clean |

Notable API tests:
- launch checks keep the jury at 50% or more and weights at 100%;
- voting refuses own entries, the sponsor's team, new and unverified accounts, duplicates and over-cap votes;
- expert judges can't be entrants, must declare conflicts first, and can't score conflicted entries;
- flagged voting blocks results until staff review; voiding new-account votes;
- hybrid results match the published formula and votes can change the winner;
- cash prize: pending in Earnings, claimable, confirmed on receipt, idempotent;
- champions exclude unconsented winners and unverified businesses;
- objective entries need evidence; results need every value verified or rejected; lowest verified time wins;
- disqualification → appeal opens a VYBE case → results wait → staff reinstate and the case resolves;
- achievements carry evidence, can be revoked, aren't re-awarded, and can be appealed;
- chains: lineage and depth, open-competition linking only, invitation settings and the daily limit;
- communities: rules on join, link and rate limits, moderation visibility, reports, roles and mutes.

## Bugs found and fixed

- **Deadlock in tests:** the vote handler checked team membership through the outer connection inside a transaction, which hangs on the single-connection test database. The check now runs before the transaction.
- **Voter check order:** a new team account got the "account too new" message instead of "the sponsor's team can't vote". Identity checks now come first.
- **Link counting:** `www.example.com` counted as two links. Fixed, with a domain test.
- **Accessibility:** an unnamed entry thumbnail link; low contrast on the Studio competition status badge (4.35:1) and the Prize Vault "Under review" pill (4.46:1). The last two were older issues found by the wider audit.

## Known limits

- **Vote integrity:** simple rules (new-account share, one-hour bursts) with human review; no device or bot-detection signals.
- **Cash prizes:** recorded, not paid. Sponsors pay winners directly until a payout provider is connected.
- **Achievements:** computed when viewed, so a business's "Reliable sponsor" shows on Champions only after its team has opened its achievements once. Achievements aren't yet shown on public profiles or the Business Passport (the API exists).
- **Chains:** a response counts toward a linked competition only if it's also entered and accepted; there's no automatic entry. Chains have no feed placement yet.
- **Communities:** text posts only (no images); one level of replies.
- **People profiles:** there's no public profile page, so Champions shows names and handles without links.
- **Language:** new pages are English; the Studio sidebar entry is translated.

## External services still needed

- **Payout provider (e.g. Stripe Connect):** cash prizes and creator payouts.
- **Optional abuse signals:** device fingerprinting or a bot-detection vendor if voting volume grows.
- **Plus everything listed for X1–X3:** translation, KYB, SMS, calendar OAuth, payments, commerce plugins.

## Security and privacy

- **Fairness:** server-side voter checks with an advisory lock against racing the cap; counts hidden until results; conflicted judge scores never count; appeals decided by VYBE, not the business; every decision audited.
- **No paid influence:** achievements, reputation and Champions use only recorded activity; ads and plans never count.
- **Privacy:** Champions shows only consented winners, at the location level they chose, and hides handles of private accounts. Expert judges don't see entrants' eligibility data.
- **Communities:** anti-spam limits enforced on the server; VYBE removals can't be undone by community moderators.

## Next milestone

**X5** (per the plan), after your approval.
