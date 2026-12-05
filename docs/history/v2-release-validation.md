# v2 validation record — 2026-11-17

## Implemented release scope

Single-day, directed travel-time proposals with WALK, traffic-unaware DRIVE, and
TRANSIT; activity durations; explicit fixed starts; user-supplied visiting windows;
optional saved starting place; original/proposed comparison; explicit approval;
transactional persistence and stale-source rejection. Activities are never dropped.
The optimizer is a bounded heuristic, not a global optimality guarantee.

Walking/driving support 20 activities plus an optional origin (441 matrix
elements). Transit supports ten locations total, within seven days past / 100 days
future, excluding DST-transition days in the local-minute model. Transit uses an
initial matrix sample then rechecks both candidate/original routes at scheduled
leg departures. Recheck failures prevent approval or retain a feasible original.
No return leg is modeled. Visiting windows are preview inputs, not stored hours.

## Automated evidence

- Go race tests with real PostgreSQL in isolated schemas; vet; test-only API build.
- Provider contract tests for endpoint, headers, masks, departure time, bounds,
  response validation, quota errors, cancellation, and redirect rejection.
- Evaluator/proposal cases: asymmetric legs, starting travel, waiting, fixed starts,
  exact window closing, impossible days, unavailable routes, date/DST boundaries,
  input preservation, cancellation, and bounded size.
- API cases: ownership, foreign inputs, quotas, source mutation during preview,
  approval expiry/replay, edit-and-revert, and concurrent apply (one success).
- TypeScript, lint, production build. Three browser scenarios exercise the real
  Go API/PostgreSQL with Clerk/Google doubles, including transit + starting place +
  visiting window → preview → cancel/stale rejection → approve → reload.
- Mobile form/comparison screenshots reviewed; horizontal overflow checked.

## Reproducible benchmark

Run from backend:

```sh
go test ./internal/routing -run TestControlledRouteQuality -v
go test ./internal/routing -run '^$' -bench BenchmarkPropose -benchmem -count=3
```

Measured on Apple M5, darwin/arm64, Go 1.26.6. Synthetic directed matrices, 20-minute
activities, 0–1440 day bounds; no HTTP, DB, network, or provider latency included.
The nearest-neighbor comparison starts at the first saved activity. Timings are
three-run medians, not production latency guarantees.

| Activities | Saved-order travel | Greedy travel | Proposed travel | Median runtime | Allocated/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5 | 23 min | 18 min | 17 min | 17.729 µs | 45,536 B |
| 10 | 73 min | 63 min | 56 min | 699.376 µs | ~1,904,435 B |
| 20 | 413 min | 143 min | 143 min | 10.589 ms | ~32,266,760 B |

All 120 orders of the five-stop fixture were evaluated: optimum 17 minutes,
matching this heuristic's result on that fixture only. Larger-case optimality is
not established. The 20-stop cap bounds computation and allocation; benchmarks
show room for future allocation work, not a reason to add workers now.

## External release gates

The local .env has server/browser Maps keys but no dedicated Routes variable.
Attempting a two-place live smoke setup failed at Places with HTTP 403,
PERMISSION_DENIED. No key values were printed or committed. No successful live
Routes or signed-in staging journey has been claimed. The user was asked to
correct Google API enablement/restrictions/billing and supply a staging URL.

Approval cache: one API instance, max 1000 entries, ten minutes, invalidated on
restart. Rate budgets are in-memory; configure Google project quotas too.
Production deployment, live auth/Google verification, and backup/monitoring
configuration remain operator gates. Automated implementation completion does
not mean those gates have passed.

## Dependency audit

Rechecked 2026-11-18 using `npm audit --json`: zero known vulnerabilities across
production and development dependencies. No package or lockfile changes were
made during this recheck. The earlier 14 development findings are no longer
reported by the current audit response; this is not evidence that a local code
patch fixed them. Audit status depends on the advisory data and should be checked
again before deployment.

## Resume verification — 2026-11-18

Repository implementation remains unchanged since the saved checkpoint. The
user-owned compose.yaml edit is preserved. A fresh Places request still returned
HTTP 403 PERMISSION_DENIED, with the generic diagnostic “The caller does not have
permission.” That response does not identify whether billing, API enablement,
key restrictions, or another provider setting is responsible.
GOOGLE_ROUTES_SERVER_API_KEY remains absent from the local .env. No secret values
were printed. Live Routes, signed-in staging, and deployment gates remain open.

## Local production-stack verification — 2026-11-18

User selected local verification; no staging environment yet. Built and started
`docker compose -f compose.yaml -f compose.routing.yaml up -d --build` using the
existing local environment. API and PostgreSQL report healthy; web is running at
http://localhost:3000, API at http://localhost:8080. Existing DB volume preserved;
other projects' containers were not changed.

Direct HTTP checks passed: /health 200; anonymous /api/v1/trips 401; invalid-token
/api/v1/trips 401; disallowed Origin 403; home, trips, terms, and privacy pages 200.
These checks used the production containers, not the build-tagged test API.
They do not establish successful Clerk authentication or the signed-in user flow.

Browser runtime reported no connected browsers (empty discovery list). Requested
the user to sign in locally and connect a browser, or perform the interactive
check manually. Containers are intentionally left running for that verification.
Routes key remains unconfigured and the last live Places request returned 403.
