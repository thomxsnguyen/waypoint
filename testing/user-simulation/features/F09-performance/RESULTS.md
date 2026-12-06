# F09 results

The slow-search run displayed Finding places. The 15-visit day reloaded in 107 ms. Fixture HTTP preview timings are in benchmarks/routing.json.

4/4 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 65 counted interactions; 8.43 s cumulative step time.

These local samples cannot establish production throughput or latency percentiles.

| Persona | Task | Outcome | ms |
| --- | --- | --- | ---: |
| [group-planner](../../benchmarks/group-planner.json) | Load and optimize a day with 15 visits | passed | 2346 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Interrupt place search then retry | passed | 1820 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Recover from an interrupted route preview | passed | 1215 |
| [frustrated-user](../../benchmarks/frustrated-user.json) | Search on a delayed connection and observe loading | passed | 3048 |

The supplemental traces contained nine successful HTML document requests (median 17.8 ms) and four successful place-search HTTP requests (median 5.0 ms). These are local transfer timings, excluding debounce and rendering. [Transport measurements](../../benchmarks/latency.json)
