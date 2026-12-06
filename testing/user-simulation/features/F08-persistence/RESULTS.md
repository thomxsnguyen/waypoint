# F08 results

Both saved stops restored. The mobile unsaved draft disappeared while the saved activity remained intact. Ownership regression returned 404 for the other traveler.

9/9 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 14 counted interactions; 6.15 s cumulative step time.

Long-lived session expiry and crash recovery during a database write remain untested.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Reload and recover both activities | passed | 639 |
| [time-constrained-traveler](../../benchmarks/time-constrained-traveler.json) | Reload and recover both activities | passed | 627 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Reload and recover both activities | passed | 680 |
| [group-planner](../../benchmarks/group-planner.json) | Reload and recover both activities | passed | 624 |
| [returning-user](../../benchmarks/returning-user.json) | Reopen earlier saved trip in a fresh browser session | passed | 978 |
| [returning-user](../../benchmarks/returning-user.json) | Reload and recover both activities | passed | 665 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Reload and recover both activities | passed | 637 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Refresh an unsaved activity edit | passed | 667 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Reload and recover both activities | passed | 632 |
