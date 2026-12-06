# Regression verification

Two regression specs failed before the fixes: late Maps authentication did not show recovery; aborted preview showed the raw fetch error; the stale dialog repeated its instruction. The final run passed the four original specs and the new five-place San Diego journey. Type checking and ESLint passed. The repository has no standalone frontend unit-test command. Go tests passed uncached under the race detector with an isolated PostgreSQL database, including persistent journeys, concurrent appends, JWT tests and transactional approval.

Chrome screenshots, raw persona steps, HTTP samples, the two-tab race and suite logs are included. Earlier shared-account bursts returned HTTP 429. The final persona harness separates workloads by a minute, preserving application rate limits. The mobile run was repeated after an automation timeout and updated to handle the browser’s new unload warning.

| Persona | Passed / attempted | Mean step (ms) |
| --- | ---: | ---: |
| first-time-tourist | 10 / 10 | 163020.7 |
| spontaneous-traveler | 12 / 12 | 1042.1 |
| frustrated-user | 13 / 13 | 1252.5 |
| time-constrained-traveler | 9 / 9 | 1062.1 |
| returning-user | 11 / 11 | 1057.7 |
| mobile-traveler | 14 / 14 | 844.1 |
| group-planner | 11 / 11 | 1571.4 |
