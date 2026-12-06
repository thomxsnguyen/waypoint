# F04 results

Marker selection followed itinerary selection in the journey regression. Removing a scheduled place reduced both counts to one.

8/8 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 11 counted interactions; 5.05 s cumulative step time.

Live map rendering, zoom, pan, overlapping markers and route geometry were not verified by a live-key run.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Select fixture map marker | passed | 519 |
| [time-constrained-traveler](../../benchmarks/time-constrained-traveler.json) | Select fixture map marker | passed | 536 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Select fixture map marker | passed | 537 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Remove a scheduled place and verify its marker disappears | passed | 1295 |
| [group-planner](../../benchmarks/group-planner.json) | Select fixture map marker | passed | 552 |
| [returning-user](../../benchmarks/returning-user.json) | Select fixture map marker | passed | 528 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Select fixture map marker | passed | 544 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Select fixture map marker | passed | 535 |
