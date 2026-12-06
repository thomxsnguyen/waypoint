# F05 results

The journey regression persisted visits on separate days and warned about a visit ending after midnight.

8/8 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 78 counted interactions; 10.00 s cumulative step time.

Moving an existing visit across days in one operation was not verified. Venue opening hours are not automatically verified according to the preview.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Schedule two visits | passed | 1346 |
| [time-constrained-traveler](../../benchmarks/time-constrained-traveler.json) | Schedule two visits | passed | 1281 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Schedule two visits | passed | 1250 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Reorder two visits | passed | 1022 |
| [group-planner](../../benchmarks/group-planner.json) | Schedule two visits | passed | 1270 |
| [returning-user](../../benchmarks/returning-user.json) | Schedule two visits | passed | 1279 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Schedule two visits | passed | 1262 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Schedule two visits | passed | 1292 |
