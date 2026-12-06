# F07 results

Two concurrent tabs produced one success and one stale rejection. The note survived reload. The supplemental test verified no writes on preview or cancel.

8/8 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 10 counted interactions; 8.05 s cumulative step time.

Persistent named what-if branches or multiple saved alternatives were not observed.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [first-time-tourist](../../benchmarks/first-time-tourist.json) | Approve preview | passed | 1057 |
| [time-constrained-traveler](../../benchmarks/time-constrained-traveler.json) | Approve preview | passed | 1055 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Reject preview | passed | 530 |
| [spontaneous-traveler](../../benchmarks/spontaneous-traveler.json) | Regenerate after rejection and approve | passed | 1175 |
| [group-planner](../../benchmarks/group-planner.json) | Approve preview | passed | 1067 |
| [returning-user](../../benchmarks/returning-user.json) | Approve preview | passed | 1059 |
| [mobile-traveler](../../benchmarks/mobile-traveler.json) | Approve preview | passed | 1057 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Approve preview | passed | 1054 |
