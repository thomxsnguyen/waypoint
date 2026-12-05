# Current checkpoint — 2026-12-01

V3 implementation is running on the local stack. Read [the v3 implementation and verification record](changes/014-v3-travel-management.md) and the December 1 entry in development-log.md. Local Places and Routes live checks passed. Optional AI needs an installed Ollama model for a live check. A real signed-in release walkthrough and production deployment remain open.

# Historical checkpoint — 2026-11-18

The user requested saving progress so remaining verification can be handled later.
Resume from this file, then read development-log.md and v2-release-validation.md. Do not restart
implementation or expand into v3 without a new request.

## Saved state

- V2 implementation and controlled automated acceptance are complete through
  commit `bfcd10b`. This does not establish production release readiness.
- Implemented: single-day proposals; walking/driving/transit estimates; optional
  starting place; fixed starts and visiting windows; comparison UI; explicit
  approval; transactional apply with stale-plan protection.
- Last verified 2026-11-17: Go race/PostgreSQL tests, vet, frontend typecheck/lint,
  production build, production test-auth isolation, and three browser scenarios.
- Benchmark results and implementation limits are in v2-release-validation.md.
- Only `compose.yaml` has an existing user-owned uncommitted edit. Preserve it;
  do not include it incidentally in a commit. Other implementation work is committed.
- The isolated `waypoint-mvp-test-db` container was stopped after validation.

## Deferred work, in order

1. Recheck local configuration without printing secrets. Last checked, `.env`
   contained a server Maps key but no `GOOGLE_ROUTES_SERVER_API_KEY`. Google
   Places returned HTTP 403 PERMISSION_DENIED during live smoke setup. The cause
   is not established; verify API enablement, key restrictions, and billing.
2. Once configured, run the opt-in Routes smoke documented in the [trip planning guide](../product/trip-planning.md) with two
   nearby real place IDs. It makes paid requests (12 matrix elements). Never
   commit keys or print their values.
3. Verify a real signed-in journey: create trip, save places, preview, cancel,
   approve, reload, and check isolation using a second account. A staging URL
   has not been supplied. Automated Clerk/Google doubles do not cover this gate.
4. Complete deployment/operator checks, including backups and monitoring, for
   the selected hosting target. No production deployment has been verified.
5. Recheck dependency advisories before deployment. On 2026-11-18 the full npm
   audit reported zero known vulnerabilities without dependency changes. The
   prior 14 development findings are no longer reported; this is dated evidence,
   not a guarantee about future advisory status.

## Working agreement

Stay within v2 scope. Write a Markdown plan before a new feature/fix, use meaningful
tests, record actual results, and make frequent focused Conventional Commits.
Keep live-provider verification distinct from automated fixtures. Do not add AI,
budgets, booking, collaboration, or other v3 features to fill a configuration wait.

Suggested resume request: “Resume Waypoint v2 from docs/history/project-handoff.md.”

## Latest resume attempt — 2026-11-18

Re-read checkpoint and validation evidence, inspected repository state, and
retried the Places diagnostic. Still HTTP 403 PERMISSION_DENIED; dedicated Routes
key absent. Requested corrected provider configuration and staging URL. Updated
full dependency audit status to zero findings. No implementation changes or
repeat automated-suite run were needed for these documentation-only updates.

## Current local session

User chose local verification (no staging). Production Waypoint containers are
running: web http://localhost:3000 and API http://localhost:8080, with the existing
DB volume. Startup and HTTP authorization/CORS smoke checks passed. Browser
runtime had no connected browsers; waiting for local sign-in/browser connection
or manual verification. Leave services available unless the user asks to stop.
Google Places still returned 403 on the last check; dedicated Routes key absent.
