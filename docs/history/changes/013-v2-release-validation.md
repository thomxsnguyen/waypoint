# v2 final validation and release evidence

Finish the committed v2 definition of done with reproducible evidence: algorithm
benchmarks at 5/10/20 activities, comparison to saved order and a simple greedy
baseline, exhaustive small-case reference, full Go/PostgreSQL and browser checks,
production build, and current dependency audit. No performance claims about paid
provider latency from local benchmarks. Record machine, command, and limitations.

Review final API/setup documentation for current origin/transit/windows/approval
behavior and remove obsolete pending-feature statements. Record a controlled
browser demonstration (external doubles + real persistence) distinctly from live
Google/Clerk staging verification. Missing credentials/deployment remain explicit
external gates, not claims of completion. If compatible security patches are
available, document and apply only those; avoid forced major upgrades/downgrades.

Dependency audit: production tree reports zero vulnerabilities. Development lint
packages report 15 affected entries (6 moderate, 9 high). The installed
TypeScript ESLint 8.72.1 has a compatible 8.73.0 update that removes its old
minimatch dependency range; update that existing transitive dependency and rerun
checks. Do not force a framework downgrade or override picomatch across major
versions. Registry latest picomatch is 4.0.7 and remains inside its reported
vulnerable range, so document unresolved upstream tooling findings honestly.

Final UI review: on failed/stale approval, refresh the day's activities and saved
places before the next comparison so another-tab changes are reflected in names
and constraint controls. Keep the error visible and old approval cleared. Cover
this by asserting another-tab notes are refreshed immediately after rejection.

Final verification: fresh Go race suite with PostgreSQL, vet, test-only API build,
frontend typecheck/lint/production build, and production test-auth isolation passed.
The final browser suite passed all three scenarios (13.7 seconds), including
refreshing another-tab notes after stale approval, origin/transit/window preview,
explicit apply, and reload persistence. Benchmarks and audit limitations are
recorded in v2-release-validation.md. Live Places resolution returned 403; successful
Google/Clerk staging verification remains blocked on external configuration.
