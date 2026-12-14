# Waypoint performance report

**The local landing page met the 2.5 s LCP target on a normal connection. It missed on the simulated slow connection.** The median slow result was 4.804 s. In the local model experiment, the busy indicator was prompt, but the median reply took 5.311 s and two separate requests failed after about 20 s.

All measurements were taken on one local development machine. No hosted production, AWS, remote model, real Gmail, live directions or real-device timings were obtained. Durations below are milliseconds unless stated otherwise. The browser durations include automation overhead. Small samples describe the observed runs only. Percentiles use nearest rank. At n = 10 both p95 and p99 are the maximum. None of these samples establishes a service-level objective.

## Public landing page in the local Docker build

[Eight fresh Chromium contexts](qa-evidence/local-load.json) at 1366 × 768 used [the read-only load probe](frontend/tests/local-load.live.ts). The slow condition combined 150 ms latency, 1.5 Mbps down, 750 kbps up and 4× CPU throttling in the Chrome DevTools Protocol. These measurements include the gallery fix and precede the later dashboard and phone navigation fixes.

| Condition | n | LCP, all trials | Median LCP | Median load event | Shift sum | Long tasks | HTTP 4xx or 5xx |
|---|---:|---|---:|---:|---:|---|---:|
| Normal | 5 | 320, 292, 256, 284, 280 | 284 | 288.1 | 0 | none | 0 |
| Slow | 3 | 4788, 4804, 4812 | 4804 | 5125.7 | 0 | 67, 61, 65 | 0 |

Each run recorded 21 resource entries. The load probe waits for fonts, both initial gallery resources and finite animations. It stops the LCP window with a keyboard interaction. Layout shift here sums observed shifts without recent input. This is a conservative proxy for CLS, without field session windows. The observed values were below the 0.1 target. [Normal capture](qa-evidence/guest/normal.png) and [throttled capture](qa-evidence/guest/slow.png).

**Photo loading before and after.** A [slow development trace](qa-evidence/baseline/browser-runs.json) showed six photos starting within 677 ms, with transfers lasting 8.85–15.45 s. The six encoded bodies totaled 2,085,746 bytes. The regression test reproduced six initial requests before the fix. Afterward, the visible and next photo totaled 534,320 bytes on each of eight local build loads, **74.4% fewer initial photo bytes**. This compares the identical underlying files. Different builds and run conditions preclude attributing a specific LCP improvement to the change. Test smaller responsive image variants next, especially for phones.

## Interactive app with a dedicated test database

The [full run](qa-evidence/final.json) at commit `c31a489` used three Playwright workers, a Next development server, the Go test handler and isolated PostgreSQL. Authentication and external services used fixtures. [The Chromium profile](frontend/tests/performance.spec.ts) used the same throttle as the landing probe. Only the browser page was throttled. Fixture setup through the request client bypassed the network simulation.

| Operation or observation | Normal | Slow + CPU throttle |
|---|---:|---:|
| Home LCP, n = 3 and 1 | 228, 188, 204 | 6560 |
| Home load events | 219.2, 172.3, 211.2 | 6738.1 |
| Create trip via setup API, n = 1 each | 21 | 20 |
| Test login to first trip card | 244 | 5458 |
| Select trip to visible overview | 136 | 869 |
| Open itinerary to empty day | 208 | 1373 |
| Add activity to visible dialog | 49 | 69 |
| Submit to saved activity visible | 61 | 859 |
| Day switch, p50 / p95 / p99 | 64 / 70 / 77 (n = 20) | 96 / 114 / 114 (n = 4) |
| Peak observed workspace event duration | 48 | 88 |
| Long tasks on home and workspace | 51 | 178, 52, 87 |
| Workspace shift sum | 0.0000 | 0.0066 |
| JS heap after GC, bytes before → after switches | 9,844,772 → 10,655,796 | 9,929,604 → 10,381,000 |
| Page requests across profile | 115 | 71 |
| Non-abort failures / canceled requests | 0 / 9 | 0 / 10 |
| Completed API calls, p50 / p95 / p99 | 13 / 21 / 21 (n = 10) | 185 / 216 / 216 (n = 10) |

Single actions each had one observation per condition. Both API samples met the 500 ms p95 target for these calls. The results use browser request responseEnd timings, excluding interrupted calls. Multi-step loads and UI saves can exceed this time considerably. Both dialog samples met the 200 ms feedback target. Event Timing entries with interaction IDs use a 16 ms observation threshold. The observed maximum is not a field INP measurement. The heap grew by 811,024 and 451,396 bytes respectively. Two snapshots cannot distinguish warm-up caches from a leak.

The normal run included repeated GET requests (trips × 2, organizer × 4, days × 5, places × 4) and a trip detail read. Navigation, development remounting and refresh after saving can repeat reads. Each profile recorded one activity POST and one persisted activity. A separate [lost-response regression](BUG_REPORT.md) explicitly counted trips after retry. The [51-trip failure trace](qa-evidence/baseline/browser-runs.json) showed an unwanted first-page fetch after page two, now covered by a controlled-clock regression.

## Workflow measurements

| Chromium task | Observations | Timing |
|---|---:|---|
| Home to first saved itinerary visible, desktop / touch | 1 each | 3085 / 4126 |
| Test sign-in complete to first visible activity, desktop / touch | 1 each | 180 / 184 |
| Login to 50 dashboard cards from 51 trips, including test login | 1 | 380 |
| Open a 30-day itinerary with 120 stored activities, four rendered on day one | 1 | 261 |
| Switch to day 30 and display its last activity | 1 | 67 |
| Fixture activity POSTs, p50 / p95 / p99 | 120 | 3 / 9 / 27 |
| Drag gesture to reordered list | 1 | 190.8 |
| Place query to matching result, including debounce | 1 | 809.1 |
| Reopen a warm map to two markers | 1 | 39.1 |
| Show route to displayed synthetic driving time | 1 | 39.7 |
| Manual reservation save to visible heading, p50 / p95 / p99 | 6 | 396 / 404 / 404 |
| Simulated Gmail connect to selectable matches, p50 / p95 / p99 | 5 | 392 / 426 / 426 |
| Import one reviewed reservation to saved status | 1 | 45 |

The 51-trip timer starts at test login on the dashboard. Setup and inserts were separate. The journey checked all five days after generation and after reopening. Its scripted question sequence and two-place fixture make the automated elapsed time unsuitable as an estimate of actual AI throughput. The map time excludes downloading Google Maps. No user-facing optimizer was available to benchmark. The route drew a synthetic 12-minute leg. It did not reorder stops.

## Live model and reliability

[Tokyo](qa-evidence/intake-after/solo.json) and [undecided](qa-evidence/intake-after/undecided.json) ran sequentially through the local model. Across 25 successful turns the busy indicator appeared in 4–109 ms with p50 / p95 / p99 of 10 / 47 / 109 ms. The complete answer and matching draft took 5,311 / 11,923 / 13,822 ms. The four Tokyo replies totaled 14.620 s and reached review. No streaming token or complete live itinerary generation measurement was available. Two other trials returned 503 at [20,024](qa-evidence/intake-after/concurrent-timeout.json) and [20,293](qa-evidence/intake-after/timeout.json) ms. These failures are outside the successful sample. The [API request deadline](backend/internal/httpapi/api.go) is 20 s. Time spent waiting for inference versus processing is unresolved. Measure queue wait, inference and validation separately before changing the deadline.

The main suite recorded 0 uncaught primary-page exceptions, 56 console errors and 1841 network failure entries. Of those entries, 1745 matched cancellation markers. The other 96 include intentionally denied connections, an offline browser, stale writes, cross-account 404s, invalid input, provider failures and a deliberately lost POST response. These are test diagnostics, not a site error rate. Offline retry surfaced an error and recovered after reconnection. No persistent freeze was observed in the completed workflows. Inspect per-case diagnostics in the [HTML report](qa-evidence/runs/final/html/index.html) and reproduce with [TESTING.md](TESTING.md).
