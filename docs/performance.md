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
