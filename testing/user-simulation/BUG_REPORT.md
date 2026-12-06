# Findings and reproductions

## QA-01 · Moderate · Local development with an invalid Maps browser key

1. Start the Next.js development frontend with the E2E test key and leave the browser Maps script unmocked.
2. Open a day with mapped activities and wait for the Maps authentication error.
3. Try to continue planning.

Observed a full-page Next.js console-error overlay for InvalidKeyMapError. Navigation behind the overlay timed out. Expected the inline map failure and editable itinerary. The development overlay and invalid test key are essential reproduction conditions. Production impact is unverified. The existing controlled failure/retry regression passed. See [captured overlay](screenshots/dev-map-error.png).

## Coverage issues

The place-search fixture returned Tokyo places for a San Diego query. Treat this as a fixture limitation. Test authentication uses synthetic identities, so live credential validation and registration remain unverified. Locator timeouts in the raw logs are recorded as blocked unless separate evidence establishes an application defect.

## QA-02 · Low · Duplicate stale-preview instruction

Open two tabs on the same saved itinerary, generate a preview in each, and apply both together. The losing tab displayed “Generate a new preview before applying.” twice. One schedule was committed, and the edited note survived reload. Show the instruction once. See [two-tab outcome](benchmarks/concurrency.json).

## QA-03 · Low · Interrupted optimization exposes a transport error

Abort a preview request with the optimization dialog open. The error reads “Failed to fetch”. Generating a new preview after connectivity returns succeeds. Explain that the saved itinerary is intact and identify the retry action. See [interrupted-operation run](benchmarks/frustrated-user.json).
