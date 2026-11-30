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
| 1 | AI-powered personalized feed | X3 | Not started | Partial today |
| 2 | Video-to-product discovery | X3 | Not started | Partial today |
| 3 | Live Trend Radar | X3 | Not started | |
| 17 | Local Discovery | X3 | Not started | Needs the location decision |
| 16 | Creator Collaboration | X3 | Not started | |
| 21 | Brand-Creator Marketplace | X3 | Not started | Payments blocked |
| 19 | Creator Affiliate Marketplace | X3 | Not started | Needs the attribution decision |
| 20 | Creator Earnings Center | X3 | Not started | Payouts blocked |
| 10 | Expanded Competition Formats | X4 | Not started | Needs the voting decision |
| 12 | Challenge Chains | X4 | Not started | |
| 13 | Achievements and Reputation | X4 | Not started | |
| 9 | VYBE Global Champions | X4 | Not started | Extends the Winners Center |
| 11 | Prize Vault | X4 | Not started | Exists as `/me/rewards`; polish only |
| 14 | Business Communities | X4 | Not started | |
| 18 | Smart Campaign Builder | X5 | Not started | Extends Ads v1 |
| 15 | Live Shopping and Broadcasts | X5 | Not started | Real video blocked by provider |
| — | Launch readiness | X6 | Not started | |
