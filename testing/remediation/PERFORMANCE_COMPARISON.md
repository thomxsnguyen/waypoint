# Before and after

| Local observation | Original | Updated |
| --- | ---: | ---: |
| Completed persona steps | 78/79 | 80/80 |
| Counted interactions per attempted step | 4.10 | 4.41 |
| Mean elapsed ms per step | 1126.0 | 21366.1 |
| Median successful place-search HTTP (ms) | 5.00 | 5.51 |
| Median HTML request (ms) | 17.77 | 17.73 |
| Median preview HTTP (ms) | 7.01 | 6.99 |
| Two-stop walking estimate (minutes) | 10 → 3 | 10 → 3 |
| Browser regression suite | 4/4 | 5/5 |
| Small mobile targets out of 27 | 8 | 0 |

The original San Diego task used two Tokyo substitutes; the updated task schedules five local fixtures. Counts include an explicit decision on mobile reload. These are automated task measurements, not a controlled estimate of productivity gains. HTTP comparison uses the original four browser specs only. Durations on a local development machine include warm-up and automation overhead. No speedup claim is supported. See benchmarks/browser.json and benchmarks/go.txt for raw HTTP and optimizer samples.

Two wall-clock outliers dominate the updated mean: one search-and-save step took 931.9 seconds and one approval step took 686.8 seconds. Both returned successful UI results. The step timer spans the entire MCP call, and these runs did not isolate the source of those delays. Investigate with continuous browser and server timing in the staging pilot.
