# Performance

## Latency check

`pnpm --filter @vybe/api perf` seeds an in-memory database, then calls the busiest read endpoints 40 times each, in-process. The numbers are **relative** (one process, no network, PGlite): use them to catch regressions, not as capacity figures.

Latest run (Milestone 8):

| Endpoint | p50 ms | p95 ms |
|---|---|---|
| Feed · For You (signed in, with ads) | 8.3 | 17.9 |
| Feed · Trending (anonymous) | 4.4 | 5.1 |
| Search | 6.7 | 7.8 |
| Business profile | 1.5 | 1.7 |
| Competitions list | 2.0 | 2.8 |
| Winners Center | 2.8 | 3.7 |
| Stories rail | 3.6 | 4.3 |
| Live listing | 1.1 | 1.7 |
| Notifications | 1.3 | 1.9 |
| Rewards wallet | 3.8 | 4.4 |
| Studio analytics (owner) | 6.0 | 7.6 |

## Changes in M8

- **Ad serving no longer settles campaigns on the feed request.** Previously each For You request ran the campaign settlement sweep. Now the server only checks the candidate campaign's own spend and marks it completed if its budget is used up. The sweep stays in the scheduled job. This removed the largest outlier on the For You feed.
- **Metrics** record request duration by route pattern, so slow endpoints show up in production (`vybe_http_request_duration_seconds`).

## Web

- Server components fetch on the server; client JS is limited to interactive parts (player, forms, chat).
- Posters load lazily; only the visible video in the feed plays.
- Fonts are self-hosted via `next/font`.

## Next

- Run a load test (k6) against staging with Postgres once it's deployed.
- Object storage + CDN for media, and adaptive streaming (HLS) from a transcoding provider.
- Cache the anonymous Trending feed and Winners Center for a short time at the edge.

## Expansion X6

### Latency check, extended

`pnpm --filter @vybe/api perf` now also covers the X1–X5 endpoints. Results from 1 December 2026, 40 runs each, in-process, relative numbers:

| Endpoint | p50 ms | p95 ms |
|---|---|---|
| Feed · For You (signed in, with ads) | 10.7 | 23.2 |
| Feed · Trending (anonymous) | 5.5 | 6.6 |
| Search | 7.7 | 9.9 |
| Business Passport | 5.5 | 6.8 |
| Local discovery | 7.3 | 8.7 |
| Trend Radar (cached for 60 s after the first request) | 0.1 | 0.3 |
| Creators | 2.0 | 3.2 |
| Communities | 1.4 | 2.1 |
| Challenge Chains | 2.4 | 2.8 |
| Champions | 2.1 | 3.0 |
| Support cases (mine) | 1.2 | 1.9 |
| Studio · Growth Score | 4.5 | 5.5 |
| Studio · Customers | 3.9 | 4.8 |
| Studio · Campaign builder | 4.4 | 5.2 |
| Studio · Conversions | 3.0 | 4.0 |

Most M8 endpoints are within 1–2 ms of their earlier numbers. The For You feed is the exception: p50 rose from 8.3 to 10.7 ms and p95 from 17.9 to 23.2 ms, from the feed signals added since (feed controls, interest targeting, sponsored buttons). Watch it on staging.

### Load test over HTTP

`pnpm --filter @vybe/api load` drives a running server with virtual users. Each one signs in once, then loops over a weighted mix with a short pause between requests:
- feed, search, business pages, Passport, competitions, live, notifications, trends and communities;
- plus view and like writes.

Settings: `LOAD_BASE_URL`, `LOAD_VUS`, `LOAD_SECONDS`, `LOAD_THINK_MS`, and `LOAD_SPREAD_IPS=1` to spread virtual users over IPs. The script exits with an error above `LOAD_MAX_ERROR_RATE` (default 1%) or `LOAD_MAX_P95_MS`, so it can gate a release.

Local runs on 1 December 2026, against the development server (embedded PGlite: **one database connection, development logging**):

| Run | Requests | Throughput | p50 | p95 | p99 | 5xx | 429 |
|---|---|---|---|---|---|---|---|
| 20 users, 30 s, one IP | 2,903 | 96 req/s | 0.9 ms | 14.7 ms | 32.2 ms | 0 | 1,866 |
| 50 users, 45 s, spread IPs | 6,205 | 137 req/s | 156 ms | 207 ms | 244 ms | 0 | 0 |

What this shows:
- **The rate limiter works under load.** From one address, two-thirds of requests got 429 once the per-IP limits were reached (feed 120/min, global 600/min, sign-in 10/min), and the server stayed healthy.
- **No errors at saturation.** With limits spread out, the single-connection embedded database is the bottleneck: every request waits its turn, so all endpoints show the same ~150 ms. That is the dev database queueing, not the code. There were no 5xx and no timeouts.
- **These are not capacity numbers.** Real capacity must be measured on staging with Postgres 16 and a connection pool, with the load generator on the trusted network.

### Before launch

1. Deploy staging with managed Postgres, then run the load test:
   - ramp to 200 virtual users for 10 minutes;
   - set `LOAD_MAX_P95_MS=500` and `LOAD_MAX_ERROR_RATE=0.005`.
2. Size the API replicas and the Postgres connection pool from that run. Repeat with the worker busy (a broadcast fan-out) to check the queue doesn't slow the API.
3. Cache the anonymous Trending feed and Winners Center at the edge (unchanged from M8).
