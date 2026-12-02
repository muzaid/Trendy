# External integrations

All vendors sit behind adapter interfaces so domain logic never depends on a specific provider. Local development uses mocks; **mocks are never presented as production-ready.**

| Capability | Adapter | Local dev (status) | Candidate providers | Milestone |
|---|---|---|---|---|
| Database | Drizzle `Db` | PGlite embedded Postgres (**working**) | Managed PostgreSQL (Neon, RDS, Supabase) | M1 |
| Video upload / transcoding / CDN | `MediaStorage` + `MediaProcessor` | Local disk + ffmpeg probe/poster + range streaming (**working, dev only**) | Mux, Cloudflare Stream, AWS MediaConvert | M2 |
| Search & similarity | (inline SQL in v1) | Postgres ILIKE over captions, hashtags, names (**working**) | Meilisearch, OpenSearch, pgvector | M2 |
| Content moderation | `ModerationProvider` | **MOCK** text keyword check (captions, comments, messages, chat, stories, ads); flagged items held for the M7 review queue | Hive, AWS Rekognition, OpenAI moderation | ✅ M2 adapter + M7 queue; provider TBD |
| Jobs / queues | `JobQueue` | In-process | Redis + BullMQ | M5/M6 |
| Email | `EmailProvider` (`services/api/src/email/provider.ts`) | **Mock:** `MemoryEmailProvider` + dev mailbox `/dev/mail`; production logs a warning | Postmark, SES, Resend | ✅ M6 (adapter + templates + List-Unsubscribe); provider TBD |
| Live video | `LiveProvider` (`services/api/src/live/provider.ts`) | **Mock:** `MockLiveProvider` loops a business video ("Simulated stream"). X5 adds `health()` (mock: "simulated", no numbers) and `recordingUrl()` (mock: the same business video, "Simulated replay") | Mux, Amazon IVS, Cloudflare Stream (ingest health, recordings, auto captions) | ✅ M7 + X5 adapter; provider TBD |
| Live captions | Host-typed captions → WebVTT for replays | **Working** (manual) | Provider auto-captions or a captioning service (e.g. Verbit, AI-Media) | ✅ X5 manual; automatic needs a provider |
| Ads billing | `GET /businesses/:id/billing` | Monthly statements computed from delivered impressions; **not charged** (no provider) | Stripe Billing / invoicing | ✅ M8 statements; charging needs the provider |
| Business verification (KYB) | Staff review queue | Manual review | Stripe Identity, Persona, Onfido | ✅ M7 (manual); provider later |
| Web push notifications | `PushProvider` (`services/api/src/push/provider.ts`) + `apps/web/public/sw.js` | **Real** web push (VAPID) when `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` are set; without them push is off and the app says it isn't available. Needs https (or localhost); iPhone needs the app added to the Home Screen | Browser push services (FCM, Mozilla, Apple), no vendor needed | ✅ Installable app + push |
| Video editing in Create (trim, text, cover, sounds) and branded downloads | Browser `MediaRecorder` + canvas (`apps/web/lib/compose-video.ts`, `branded-video.ts`) | **Working** on the device, real time, nothing uploaded until posting. Camera needs https (or localhost) | Server-side transcoding (Mux, MediaConvert) for faster or longer edits | ✅ |
| Machine translation | `TranslationProvider` (`services/api/src/translation/`) | **Working with free providers:** `mymemory` (hosted, no account, daily limit; text goes to MyMemory) or `libretranslate` (self-hosted, text stays on your servers). Translations are cached per text and language, labelled with the provider, and can be reported. If the provider is down or over its limit the API answers 503 with a clear message. `mock` remains for development; production default is **off** | DeepL, Google Cloud Translation (paid, higher quality and volume) | ✅ Free providers (`TRANSLATION_PROVIDER`) |
| Business identity & registration checks (KYB) | Verification levels (manual review) | Staff review uploaded documents; the UI says no automated check is performed | Persona, Onfido, Stripe Identity, company registries | ✅ X1 levels; vendor TBD |
| Calendar sync | `.ics` download per booking | Works today; no two-way sync | Google Calendar, Microsoft 365 (OAuth) | ✅ X2 .ics; sync later |
| Booking deposits & no-show fees | — | **Not available**: bookings are paid at the business | Payment provider (Stripe Connect) | Blocked on the payments decision |
| Creator payouts | Earnings ledger (`creator_earnings`) | **Not available**: fees and commissions are recorded; businesses pay creators directly | Stripe Connect (payouts, tax forms) | Blocked on the payments decision |
| Affiliate sale attribution | Signed merchant postback (`POST /affiliate/postback`) + `vybe_aff` on checkout links | **Working** (needs the business to integrate its checkout) | Shopify / WooCommerce apps could send postbacks automatically | ✅ X3 |
| Geocoding | Curated city list | Working (no external service); "near me" picks the nearest city in the browser | Mapbox, Google Places for addresses | Later, if needed |
| Cash competition prizes | Recorded in Earnings (`competition_prize`); sponsor pays the winner directly | **Recorded, not paid** | Stripe Connect payouts | Blocked on the payments decision |
| Vote integrity | Built-in rules (new-account share, one-hour bursts) + staff review | Working; simple first check | Device/abuse signals (e.g. a bot-detection vendor) | Later, if voting volume grows |
| Push / SMS | Channel adapter | Not built — shown as "Soon" in settings | APNs/FCM (Expo push), Twilio | Mobile app kickoff in M8; push later |
| Job queue | `enqueue` / `runJobs` (`lib/jobs.ts`) | Postgres queue (also production-capable) | Redis/BullMQ or SQS adapter if volume requires | ✅ M6 — [ADR 0002](adr/0002-job-queue.md) |
| Payments, payouts, tax | `PaymentProvider` | Mock ledger | Stripe Connect, Adyen for Platforms | M5+ |
| Carrier tracking | Signed webhook `POST /webhooks/carrier` (HMAC of the raw body, `CARRIER_WEBHOOK_SECRET`, replay-safe) | **Mock:** dev-only simulator (`/dev/carrier/:id/simulate`, labelled in the Studio) + sponsor photo evidence | AfterShip, EasyPost (map their events to the webhook) | ✅ M5 (adapter); provider TBD |
| Digital vouchers | Sponsor-issued codes (encrypted, winner-only) | Sponsor enters the code in the Studio | Tango, Tremendous | ✅ M5 (manual); provider later |
| Age assurance | `AgeAssuranceProvider` | Self-declared DOB (current) | Yoti, Persona | Later (per-market requirement) |
| Analytics warehouse | `AnalyticsSink` | Postgres daily roll-ups written in-request (**working**) | BigQuery, ClickHouse (+ queue) | M3+ |
| Merchant checkout attribution | UTM parameters + `vybe_aff` / `vybe_adclick` on outbound links; signed postbacks | **Working** (needs the business to integrate its checkout) | Shopify / WooCommerce apps sending postbacks | ✅ X3 affiliates, X5 ads |
| Ad conversions | Signed postback `POST /ads/conversions` (same key as affiliates) | **Working**; only reported, signed purchases count | Same as above | ✅ X5 |
