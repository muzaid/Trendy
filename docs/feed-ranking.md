# Feed ranking & metrics (v1)

The ranking is deliberately simple and explainable. Source: [packages/domain/src/content.ts](../packages/domain/src/content.ts).

## Eligibility (always applied first, server-side)
A video can appear in any public surface (feed, search, business grid, direct link) only if it is **published**, **approved by moderation**, its owner account is active, its business (if any) is active, its media is ready, it is available in the viewer's country (`allowed_countries`), and its visibility allows the viewer (public, or followers-only when the viewer follows the business). See `publicEligibility()` in `services/api/src/modules/videos/query.ts`.

## Tabs
| Tab | Candidates | Order |
|---|---|---|
| For You | Eligible videos from the last 60 days (pool of 400) | `rankScore` |
| Trending | Eligible videos from the last 14 days | `trendingScore` (no personalisation) |
| Following | Videos from businesses the viewer follows | Newest first |
| Local | Videos whose origin country = viewer's country | Newest first |
| Deals | Eligible videos tagging at least one live, approved, on-sale product (last 60 days) | `rankScore` |

`rankScore = log2(2 + engagement) × boosts ÷ (ageDays + 1)^1.15`, where engagement = likes×3 + comments×4 + saves×5 + shares×6 + views×0.25, and boosts are ×1.35 (follows the business), ×1.25 (business category is one of the viewer's declared interests), ×1.1 (same country).

`trendingScore = engagement ÷ (ageHours + 2)^1.5`.

Sponsored/paid-partnership videos are ranked like any other video in v1 and are always labelled. Paid placement (ads) arrives in M7 and will be separated and labelled as "Sponsored".

## Metric definitions
- **Qualified view:** a playback report with ≥ 2 s of watch time. Counted on `videos.view_count` and `video_metrics_daily.views`.
- **Unique viewers:** distinct (viewer, video, day); viewers are a user ID or, for anonymous visitors, a salted hash of IP + user agent (raw IPs are not stored).
- **Watch time / completions:** summed per day from playback reports.
- **Likes / saves / comments / shares:** counted when the action happens; counters on `videos` are kept consistent with the underlying rows.
- View metrics in the **development seed** are synthetic and labelled as such in the Studio.

## Known limits (v1)
Offset pagination over a ranked pool can repeat/skip items if rankings shift between pages; the client de-duplicates. Engagement-manipulation detection (bot views, like rings) is scheduled with the fraud adapter in M7.
