# Testing Waypoint as a traveler

Start with [coverage](FEATURE_COVERAGE.md), [usability](USABILITY_REPORT.md), [bugs](BUG_REPORT.md) and [performance](PERFORMANCE_REPORT.md). The initial exploratory pass is recorded in [actions and browser snapshots](qa-evidence/blind/actions.txt). No human subjects were recruited.

For the subsequent flight and reservation audit, see [booking coverage, defect evidence and reruns](BOOKING_AUDIT.md).

## Results in this working copy

**Tested application commit `c31a489`** on December 14, 2026. The [main report](qa-evidence/runs/final/html/index.html) recorded 294 passes in 310.35 s. The [alternate build](qa-evidence/runs/unconfigured/html/index.html) recorded three passes in 4.37 s. Both runs had zero skipped, flaky or unexpected results. The local Docker build, TypeScript check, lint, guest smoke and absence of test sign-in markers in the built application were checked separately.

| Playwright | Chromium | Firefox | WebKit | Total |
|---|---:|---:|---:|---:|
| Regular | 100 | 97 | 97 | 294 |
| Gmail unconfigured | 1 | 1 | 1 | 3 |
| **Passed** | **101** | **98** | **98** | **297** |

These 101 distinct cases produced 285 browser interaction runs plus 12 project runs of four helper tests. All 15 complete-journey executions and nine recovery executions passed. The HTML reports opened in Chromium. The 15 journey traces passed ZIP integrity checks and all 15 videos loaded a first frame. Sample [touch journey recording](qa-evidence/runs/final/results/complete-journeys-I-·-touc-0ac1f-and-returns-to-a-saved-trip-chromium/video.webm) and [trace](qa-evidence/runs/final/results/complete-journeys-I-·-touc-0ac1f-and-returns-to-a-saved-trip-chromium/trace.zip) are in this working copy. Playwright may generate different folder names on another run.

The [retained run index](qa-evidence/baseline/run-index.json) covers 43 reports including discovery lists, intentional reproductions and the final runs. It records 1,541 executed outcomes, 1,497 expected and 44 unexpected, plus 63 skipped or listed entries. These counts include repeated tests and test setup failures. Superseded reports and standalone live probes are outside this index.

The blind session preceded the [original 38 Chromium cases](qa-evidence/baseline/existing.txt). All passed despite the planner loop. The [historical results](qa-evidence/baseline/browser-runs.json) retain failed runs, including a 284/285 run that exposed the page reset. After the fix [291/291 passed](qa-evidence/pre-mobile.json). Phone screenshots then prompted one additional cross-engine case. Earlier runs and repeated reproductions are excluded from the final counts.

The [Go race results](qa-evidence/go-results.json) contain 52 passing top-level tests and 43 passing subtests. The two top-level skips were the child-process entry point for Redis and the disabled live Google Routes smoke test. The Redis parent proof ran both children. [Selected output](qa-evidence/go-proofs.txt) shows one successful approval, 49 conflicts and one activity after ten replays. A separate lost-response test raced 12 creations. The two Redis-backed processes accepted 240 of 300 requests from one user and 2,000 of 2,100 across users. Both limits rejected the remainder. The full Go run used the race detector and `go vet ./...` also passed.

## Reproduce the regression

Use a local clone with Go 1.26+, Node 24+, npm and Docker. The following commands run from the repository root in a single shell. The final local run used Node 26.7.0 and Go 1.26.6 on macOS arm64. Keep ports 3100, 18080, 55439 and 56389 free. The disposable database name must end in `_test`. The Redis proof expects a fresh instance. Keep the same shell environment for subsequent steps.

```sh
docker run --rm -d --name waypoint-qa-test -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=waypoint_test postgres:16-alpine
docker run --rm -d --name waypoint-qa-redis -p 127.0.0.1:56389:6379 redis:7-alpine
export TEST_DATABASE_URL='postgres://postgres:proof@127.0.0.1:55439/waypoint_test?sslmode=disable'
export TEST_REDIS_URL=redis://127.0.0.1:56389
export NEXT_TELEMETRY_DISABLED=1
(cd frontend && npm ci && npx playwright install chromium firefox webkit ffmpeg)
docker exec waypoint-qa-test pg_isready -U postgres -d waypoint_test
(cd backend && go test -count=1 -race ./... && go vet ./...)
(cd frontend && npm run typecheck && npm run lint && npm run build)
(cd frontend && QA_RUN=final npm run test:e2e)
(cd frontend && QA_NO_GMAIL=1 QA_RUN=unconfigured npm run test:e2e)
node testing/qa/results.mjs final unconfigured
```

On Linux, use `npx playwright install --with-deps chromium firefox webkit` for browser OS dependencies. CI installs all three engines, checks the production bundle for test credentials, runs the two browser configurations and uploads reports on success or failure. CI uses two workers, the local default is three. No automatic retries are configured. Run a named file or title with a **new** run name to preserve previous evidence.

```sh
(cd frontend && QA_RUN=tokyo npm run test:e2e -- complete-journeys.spec.ts --project=chromium)
(cd frontend && QA_RUN=layout npm run test:e2e -- accessibility.spec.ts)
(cd frontend && QA_RUN=timing npm run test:e2e -- performance.spec.ts --project=chromium --workers=1)
(cd backend && go test -race ./internal/httpapi -run '^TestRetryTripCreation$' -count=3)
```

The [test API](backend/cmd/e2e/main.go) binds to loopback and uses a disposable PostgreSQL schema. The dev-only Next session adapter and production header exercise account switching. A random browser identifier scopes both fixture and page requests to the same traveler for each case. The full run starts these services automatically. Stop any manually started test servers before toggling Gmail because the client ID is compiled into the frontend. A normal production build rejects the test adapter. Never point these commands at personal databases, mailboxes or real booking providers.

### What the test actually exercises

- The browser renders Waypoint. Go and PostgreSQL store and reread trips, activities, and organizer entries. Browser tests exercise explicit confirmation in chat. The separate Go integration test `TestApprovalProof` covers PostgreSQL approval consumption. Selected tests inject missing responses, outages, slow requests and concurrent updates. The three [performance tests](frontend/tests/performance.spec.ts) run only in Chromium because two use the Chrome DevTools Protocol and the scale case shares their profile run.
- Regular runs use synthetic travelers. Google Maps, Routes, Gmail, Places, Wikipedia, geolocation and model outputs are controlled in the tests. In the automatic generator, the Go API uses an in-process test model and real scheduling and persistence code. A two-venue Tokyo fixture exercises repeated visits. It cannot establish real five-day trip quality.
- [Gmail without configuration](frontend/tests/unconfigured.case.ts) runs in a fresh frontend with no client ID. The regular import suite uses synthetic confirmations, reviews, newsletter noise, competing references and multipart email bodies. No real Gmail tokens are needed.
- The [role-based control inventory](qa-evidence/controls.md) is a baseline snapshot. Passing a workflow covers its asserted branches. External effects and missing features are listed in the matrices. Test identities do not verify Clerk account security or third-party callbacks.

## Review the evidence

Use the [local HTML report](qa-evidence/runs/final/html/index.html) or run the viewer. The [unconfigured report](qa-evidence/runs/unconfigured/html/index.html) is separate. Each run also produces `results.json` and a `results/` folder under `qa-evidence/runs/<run>/`. Large browser artifacts are retained locally and by CI, outside Git. The portable [verified summary](qa-evidence/final.json) and [alternate configuration](qa-evidence/unconfigured.json) contain every case, browser, duration, measurement and diagnostic totals. The summary exporter returns nonzero for unexpected, skipped or flaky cases.

```sh
(cd frontend && npx playwright show-report ../qa-evidence/runs/final/html)
```

Choose a test and open its attachments. Failed cases retain screenshots, video, a trace and browser diagnostics. Complete journeys retain video and trace on success as well. The layout case includes mobile screenshots. The JSON diagnostics attach console errors, rejected requests and paths without query strings. Page exceptions fail the case. Exceptions and console entries are collected on the primary tab. Network diagnostics cover the browser context. Fault injection and intentionally canceled requests are counted separately from test failures. Reusing a run name replaces that run's browser artifacts. Historical traces are also available from the bug report in this working copy.

## Optional local integration checks

With the local Docker app configured as described in the [README](README.md), the two read-only scripts below exercise the public build at localhost:3000. The first requires Clerk development configuration and stops at the identity dialogs. It never submits an address. The second runs five normal and three throttled loads using fresh browser contexts.

```sh
(cd frontend && node tests/guest.live.ts && node tests/local-load.live.ts)
```

The live AI experiment used the local Ollama model `qwen2.5:1.5b` and no hosted model key. If the local stack does not already provide it, start the service and pull the model first. The isolated proxy exposes just generation on loopback.

```sh
docker compose -f compose.yaml -f compose.ai.yaml up -d ollama
docker compose -f compose.yaml -f compose.ai.yaml exec -T ollama ollama pull qwen2.5:1.5b
docker run --rm -d --network waypoint_default --name waypoint-qa-ollama -p 127.0.0.1:18434:80 -v "$PWD/testing/qa/ollama.conf:/etc/nginx/conf.d/default.conf:ro" nginx:1.28-alpine
```

Run these two processes in separate terminals from the repository root after the regular suite exits. Export the same test database URL in the backend terminal. Port 18081 has its own schema.

```sh
(cd backend && WAYPOINT_LIVE_E2E=1 go run -tags=e2e ./cmd/e2e)
```

```sh
(cd frontend && WAYPOINT_E2E=1 NEXT_PUBLIC_API_BASE_URL=http://localhost:18080 NEXT_PUBLIC_GMAIL_CLIENT_ID=test-client NEXT_PUBLIC_MAPS_BROWSER_API_KEY=test-key npm run dev -- --port 3100)
```

The scripts redirect tested API calls to 18081. Run sequentially in a third terminal. They respect model request limits. The full conversational probe can expose live model failures and is outside the deterministic CI gate. Output is saved incrementally, including the failing turn. See [live AI findings](qa-evidence/ai-results.md).

```sh
cd frontend
QA_ISOLATED=1 QA_OUTPUT=../qa-evidence/runs/new-intake node tests/ai-intake.live.ts
QA_ISOLATED=1 QA_SCENARIO=C QA_OUTPUT=../qa-evidence/runs/new-group node tests/ai-intake.live.ts
QA_GUARDS_ONLY=1 QA_OUTPUT=../qa-evidence/runs/new-guards node tests/ai-day.live.ts
QA_OUTPUT=../qa-evidence/runs/new-day node tests/ai-day.live.ts
```

Stop the two foreground servers with Ctrl+C. Remove only the disposable containers created for testing. Omit the proxy line if the optional experiment was skipped.

```sh
docker stop waypoint-qa-ollama
docker stop waypoint-qa-test waypoint-qa-redis
```

## Reservation regression

Run the [test database and browser setup](#reproduce-the-regression) first. These checks use temporary PostgreSQL schemas and synthetic mail, files and accounts. Model output for this browser suite is deterministic. The Gmail tests exercise simulated Google responses. They cannot measure inbox coverage or consent for a real Google account.

```sh
(cd backend && go test -count=1 -race ./... && go vet ./...)
(cd frontend && QA_RUN=wp-final npm run test:e2e -- /audit-actions.spec.ts /audit-journeys.spec.ts /reservation-schedule.spec.ts /booking-identity.spec.ts /booking-notices.spec.ts /confirmation-import.spec.ts /confirmation-files.spec.ts /organizer-management.spec.ts --workers=3)
(cd frontend && QA_NO_GMAIL=1 QA_RUN=wp-no-gmail npm run test:e2e -- --workers=2)
```

The [trip scenario](frontend/tests/audit-journeys.spec.ts) imports four synthetic messages as three bookings without typing booking fields. For a 15:00 Tokyo arrival the first visit starts at 16:00. The hotel check-in at 15:00 prompts a reminder. A six-hour delay triggers a conflict with the saved visit. The [schedule cases](frontend/tests/reservation-schedule.spec.ts) also exercise a suggested move to 18:45 and a second change before save. The API rejects a suggestion that would now overlap a transfer.

The [Organizer cases](frontend/tests/organizer-management.spec.ts) search passenger lists, move bookings between owned trips and test simultaneous expense saves from two tabs. The [document tests](frontend/tests/confirmation-files.spec.ts) generate text and scanned PDFs, PNG and JPEG confirmations locally. The [notice tests](frontend/tests/booking-notices.spec.ts) cover ambiguous cancellations and stale receipts. The [identity tests](frontend/tests/booking-identity.spec.ts) cover passengers with separate tickets and packages with one code across booking types.

### Local results on December 14, 2026

At `63891b2` the focused browser command reported `120 passed (1.6m)` in Chromium, Firefox and WebKit. The Gmail-disabled command reported `3 passed (5.0s)`. Neither had skips, retries or unexpected outcomes. The API passed the Go race suite and vet at `ed9a8a7`, the last backend change. The web and API production images built locally.

An earlier, wider run during development had 442 passes and two WebKit failures in 444 cases. Navigation interrupted a read during the carrier-link and departure-day tests. The tests now wait for saved bookings and exercise manual entry through the UI. Both cases passed in the focused run. The wider suite was not repeated in full.

The optional [local Ollama probe](BOOKING_AUDIT.md#waypoint-booking-audit) used `qwen2.5:1.5b` with synthetic places. For a 07:00–10:00 flight, 11:30–12:30 lunch and 13:30 hotel check-in, `node tests/booking-day.live.ts` printed the following result on one run.

```json
{"planMs":7531,"unchangedBookings":3,"visits":["13:45","15:00"]}
```
