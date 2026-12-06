# Feature scorecard

Qualitative reviewer assessment, using the original correctness/usability/reliability/performance/organization weights (30/25/20/15/10). Scores apply only to tested paths.

| Area | Previous | Updated | Evidence |
| --- | ---: | ---: | --- |
| F01 authentication | 8.00 | 8.00 | The journey regression switched accounts and denied traveler B access to A’s trip. |
| F02 trip-management | 8.50 | 8.50 | The returning traveler renamed a trip. The journey regression deleted one and rejected shrinking dates across existing activities. |
| F03 destinations | 7.65 | 8.00 | Usability +1, organization +1. Discovery now schedules the identified place in the same workspace. |
| F04 map | 7.35 | 7.55 | Reliability +1. Late SDK rejection has inline recovery; invalid-key navigation succeeded. |
| F05 itinerary | 8.25 | 8.25 | The journey regression persisted visits on separate days and warned about a visit ending after midnight. |
| F06 optimization | 8.10 | 8.35 | Usability +1. The interrupted preview identifies the retry action; mode-specific help occupies less space. |
| F07 route-simulation | 8.25 | 8.50 | Usability +1. Concurrent stale rejection gives one instruction. |
| F08 persistence | 8.50 | 8.50 | Both saved stops restored. The mobile unsaved draft disappeared while the saved activity remained intact. Ownership regression returned 404 for the other traveler. |
| F09 performance | 7.65 | 7.65 | The slow-search run displayed Finding places. The 15-visit day reloaded in 107 ms. Fixture HTTP preview timings are in benchmarks/routing.json. |
| F10 navigation | 7.65 | 7.65 | Navigation was stable across trips. Scheduling required switching from Discover to Itinerary and selecting the saved place again. |
| F11 mobile-accessibility | 7.40 | 7.65 | Usability +1. Measured small touch targets fell to zero. |
