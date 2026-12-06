# F03 results

Ratings and review count appeared for the museum. The other venue had no stars. The regression verified per-place Yelp links and saved-place notes.

8/9 steps passed (88.9%). 0 failed, 1 blocked, 0 unsupported steps attempted. 52 counted interactions; 19.05 s cumulative step time.

Five San Diego queries returned the same Tokyo fixtures. Arbitrary real-world venue relevance and deduplication across providers are unverified.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Search and save available destinations | passed | 1924 |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Find five distinct San Diego stops | blocked | 3664 |
| [time-constrained-traveler](../../benchmarks/time-constrained-traveler.json) | Search and save available destinations | passed | 1928 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Search and save available destinations | passed | 1920 |
| [group-planner](../../benchmarks/group-planner.json) | Search and save available destinations | passed | 1926 |
| [group-planner](../../benchmarks/group-planner.json) | Organize 15 additional destinations over four days | passed | 1942 |
| [returning-user](../../benchmarks/returning-user.json) | Search and save available destinations | passed | 1913 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Search and save available destinations | passed | 1917 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Search and save available destinations | passed | 1920 |
