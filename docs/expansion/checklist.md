# Expansion checklist (living)

Status values: **Not started** · **In progress** · **Implemented, needs testing** · **Complete and tested** · **Blocked** (by a provider or decision).

Assessment and plan: [m0-assessment.md](m0-assessment.md).

| # | Feature | Milestone | Status | Notes |
|---|---|---|---|---|
| — | Feature flags | X1 | Complete and tested | Admin UI, audit, percentage and country rollout |
| — | Ledger foundation | X1 | Implemented, needs testing | Unit-tested library; first real use is Loyalty (X2) |
| — | Playwright end-to-end tests | X1 | Complete and tested | 7 journeys (desktop and phone); CI job added. First CI run pending |
| 23 | Global Language System | X1 | Partial | Infrastructure, RTL, en/ar/ur shell, settings, translate toggle with mock provider. Most pages still English; drafts need professional review; provider not chosen |
| 24 | Support and Dispute Center | X1 | Complete and tested | Customer, business and staff flows. Not yet merged with the prize-dispute and appeal flows (linked by type, shown separately) |
| 22 | Business Verification Levels | X1 | Complete and tested | Manual review; blocked on a KYB vendor for automated checks; phone check needs SMS provider |
| 8 | Product and Service Catalog | X1 | Complete and tested | Services, fulfilment options, tags. Bookable services arrive with Booking (X2) |
| 5 | Business CRM and Customer Inbox | X2 | Complete and tested | Contacts, notes, labels, stages, follow-ups with reminders, consented manual leads, export and erase. Inbox stays the conversation tool |
| 7 | Appointments and Booking | X2 | Complete and tested (one calendar per business) | Slots in the business time zone, concurrency-safe, reminders, .ics. Not built: per-staff schedules. Blocked: deposits (payments), two-way calendar sync (OAuth) |
| 6 | Loyalty and Rewards | X2 | Complete and tested | Staff-issued and booking points, tiers, rewards, birthday opt-in, inactivity expiry, single-use codes. Legal review per country before launch |
| 4 | Business Growth Score | X2 | Complete and tested | Six explained factors; ad spend proven not to change it; daily snapshots |
| 25 | Business Passport | X2 | Complete and tested | Sections the business controls; verified-interaction reviews with moderation and replies; correction/closure via Support Center |
| 1 | AI-powered personalized feed | X3 | Complete and tested | Reasons, hide/show-less, reset, diversity, engagement-based interest signal. No ML model: transparent scoring |
| 2 | Video-to-product discovery | X3 | Complete and tested | Similar offerings; contact/booking routes from X1–X2; affiliate disclosure notices |
| 3 | Live Trend Radar | X3 | Complete and tested | Windows, country, category; privacy & concentration thresholds; links to videos, businesses, competitions. City-level trends not offered (privacy) |
| 17 | Local Discovery | X3 | Complete and tested | Curated cities, radius, near-me in browser only; events, offers, competitions, videos |
| 16 | Creator Collaboration | X3 | Complete and tested | Invites, terms acceptance, deliverables with disclosure check, review loop, cancel, disputes via Support |
| 21 | Brand-Creator Marketplace | X3 | Complete and tested | Briefs, applications, shortlist/decline/accept. Payments blocked (payout provider) |
| 19 | Creator Affiliate Marketplace | X3 | Complete and tested | Offers, codes, tracked links, signed postbacks, refunds, hold/release, velocity holds. Needs merchant integration per business |
| 20 | Creator Earnings Center | X3 | Implemented; payouts blocked | Categories and buckets with history. Competition prizes not yet linked (Prize Vault, X4); no payouts or tax documents until a payout provider |
| 10 | Expanded Competition Formats | X4 | Complete and tested | Public vote, hybrid (jury ≥ 50%), objective challenges, expert panels with conflicts, published tie rules, vote integrity flags with staff review, disqualification + appeal via Support |
| 12 | Challenge Chains | X4 | Complete and tested | Lineage, depth and per-person limits, invitations with settings and daily limit, prize note (only entered + accepted responses count) |
| 13 | Achievements and Reputation | X4 | Complete and tested | 9 code-defined achievements, evidence stored, expiry, staff revoke/restore, appeals via Support. Computed on read (no background job) |
| 9 | VYBE Global Champions | X4 | Complete and tested | Consented + delivered + verified business only; recognised sponsors; corrections via Support |
| 11 | Prize Vault | X4 | Complete and tested | Issuer contact, rules link, help link; cash prizes claimable and recorded in Earnings. Payouts blocked (provider) |
| 14 | Business Communities | X4 | Complete and tested | Rules on join, team + member moderators, mute/ban, hide/remove/restore, reports, anti-spam limits |
| 18 | Smart Campaign Builder | X5 | Complete and tested | Goals, call to action, product card, interests (self-chosen only), schedule with time zone, labelled estimates, confirmed launch, idempotent. Purchase goal via signed postbacks; Studio Conversions report. Charging needs a payment provider |
| 15 | Live Shopping and Broadcasts | X5 | Complete and tested (video simulated) | Broadcast types, disclosures, 3 pins with price/availability disclosure, host captions → WebVTT, control room with health, taps, summary, 30-day replays. Real ingest, health numbers, recordings and auto-captions blocked on a video provider |
| — | Launch readiness | X6 | Complete and tested (public launch has external blockers) | Route security, kill-switch and privacy inventories in CI; data export and account deletion; worker process with a tick lease; load and abuse tests; 62-page axe sweep and 35-page phone reflow in CI; deployment and rollback runbook; CI web image fixed. Go/no-go list: [production-readiness.md](../production-readiness.md) |
