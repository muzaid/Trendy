# Competition engine (M4)

Pure rules live in [packages/domain/src/competition.ts](../packages/domain/src/competition.ts) (unit-tested, no I/O). The API ([services/api/src/modules/competitions](../services/api/src/modules/competitions)) is authoritative: it calls the domain for every decision and records what it decided.

## Lifecycle

```
draft ──submit──▶ review_pending ──staff approve──▶ scheduled ──clock──▶ active ──clock──▶ submission_closed ──▶ judging ──finalize──▶ finalized
  │                    │  └─ staff reject (with note) ─▶ draft                                                                                   │
  └──(low-risk prizes)─┴──────────────────────────────▶ scheduled / active                                         any pre-final state ──▶ cancelled (reason required)
```

- Clock transitions run lazily on every read and in a 60-second background tick (`tickCompetitions`). Production: a scheduled job.
- On close, every entry's likes/views are **frozen** into `metric_snapshot`, so engagement judging can't be gamed after the deadline.
- Rules are **locked** once a competition leaves draft. Each submission writes an immutable `competition_rule_versions` row (snapshot + generated official rules). Entries and results record the version they were made under.

## Launch gate (`launchCheck`)

A competition can't leave draft until all of these hold:

| Area | Checks |
|---|---|
| Schedule | start and end set; 1 hour ≤ duration ≤ 90 days; not in the past; results date between close and close + 30 days |
| Content | description ≥ 40 characters; clear entry instructions |
| Judging | rubric with unique criteria (jury); a metric (engagement); random draws only where every country's policy allows them |
| Eligibility vs country policy | competitions enabled in each country; minimum age ≥ the country's competition age; purchase-linked entry only where allowed |
| Prizes | a 1st place, places 1..N without gaps, a declared value, terms, cash paid via payouts, physical prizes ship to every eligible country |
| Guaranteed reward | if offered: exact criteria, unit value, **cap**, and committed inventory ≥ cap |
| Assurance | medium/high-value prizes and reward pools need evidence uploaded (and later verified) |
| Confirmations | the business confirms it holds/funds every prize, has legal authority, and the rules are accurate (audited) |

## Prize risk tiers & assurance

Risk is computed per prize line (unit value × quantity) and for the whole reward pool (unit value × cap), using indicative FX to USD (`RISK_FX_TO_USD`, development values).

| Tier | Rule | Required before launch |
|---|---|---|
| Low | < $100, not cash | Business declaration (shown publicly as “Declared by sponsor”) |
| Medium | $100–$999, or cash < $500 | Evidence (invoice, inventory photo, funding or provider confirmation) **and** VYBE staff review |
| High | ≥ $1,000, or cash ≥ $500 | Same as medium. Deposit/escrow through the payment provider is planned with payouts (M5+); until then staff review is the control |

A verified prize shows **“Verified by VYBE”**. If a verified prize's value, type or quantity changes, its assurance resets and needs review again. Staff can reject individual items with a note, which sends the competition back to draft.

## Entries

`POST /competitions/:id/entries` runs inside a transaction that locks the competition row (so per-person limits can't be raced) and checks:

- **Eligibility** (`evaluateEligibility`): account in good standing, not a member of the sponsor's team, country, min/max age, account age, follows the business (if required), entry limit. A snapshot of the facts is stored with the entry.
- **Video** (`checkEntryVideo`): owned by the entrant, published, public, approved by moderation, posted after the start (if required), duration window, required hashtag, featured product (if required).
- The entrant must accept the official rules; **public consent** to be named if they win is a separate, optional choice.

Entries are `submitted` (or `accepted` with auto-accept), then reviewed by the business; rejections require a reason the entrant sees. Entrants can withdraw while the competition is open.

## Judging & results

- **Jury rubric:** each judge (permission `competitions.judge`) scores every criterion 0–10. Entry score = weighted to 100, averaged across judges. Every accepted entry must be scored before finalising.
- **Engagement:** the frozen metric snapshot.
- **Random draw:** only where policy allows; seeded shuffle (mulberry32 over SHA-256 of competition id + sorted entry ids), seed recorded as evidence.
- **Ranking** (`rankEntries`): score ↓, then earliest submission (the published tie-break), then entry id. **One prize per person.**
- Eligibility is **re-checked at award time**; anyone who no longer qualifies is excluded and recorded.

`finalize` runs in one transaction with the competition row locked. It writes `competition_results` (rank, score, prize, rules version, method, evidence) and `competition_awards`. Awards have unique constraints per (competition, user, kind), so retries can't issue duplicates; a second call returns `{ alreadyFinalized: true }`.

**Guaranteed participant reward:** every accepted, still-eligible entrant qualifies, one per person, in order of submission, up to the cap (`allocateParticipantRewards`). Anyone beyond the cap is counted (`overCap`) but not promised anything — the cap is shown before entry.

## Privacy

Public results name a winner and show their video **only** if they opted in at entry; otherwise they're listed as “Winner”. Eligibility snapshots and judging notes are visible only to the sponsor's team.

## After finalisation (M5)

Publishing reserves every prize in the obligations ledger. Finalising issues one fulfilment case per award: claims, delivery evidence, disputes, expiry to alternates, overdue escalation and the Winners Center. See [fulfillment.md](fulfillment.md). Sponsors whose new competitions are frozen by the escalation policy get a 403 with the reason when they create or submit.
