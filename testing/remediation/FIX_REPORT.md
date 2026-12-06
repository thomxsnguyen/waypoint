# Resolution record

## QA-01 · Fixed and verified

Open an itinerary with an invalid browser Maps key after the SDK ready callback. frontend/components/day-map.tsx.

Notify mounted maps on authentication failure, clear readiness and allow retry. journey.spec.ts delays authentication failure until after readiness, retries and checks both markers. Invalid-key Chrome run displayed inline recovery and navigated to Discover. The provider can still log a developer-console error.

## QA-02 · Fixed and verified

Apply two previews for the same day from different tabs. frontend/components/optimization-dialog.tsx.

Use the server conflict message once. Keep the refresh after conflict. optimization.spec.ts asserts the exact error. benchmarks/concurrency.json records one accepted proposal, one rejection, and the edited note after reload.

## QA-03 · Fixed and verified

Abort the preview request, restore connectivity and generate again. frontend/components/optimization-dialog.tsx.

Explain retry and saved-state safety for preview failures. An unconfirmed apply instead tells the traveler to review the refreshed day. optimization.spec.ts aborts and retries. Unknown apply outcomes intentionally receive different wording.

## UX-01 · Fixed and verified

Save a venue, then schedule it for a specific day. frontend/app/trips/[tripId]/places/page.tsx, frontend/components/activity-form.tsx.

Open the existing activity form from the saved venue, preselect it, and load trip days on demand. san-diego.spec.ts schedules five places, then reloads and checks all five. journey.spec.ts exercises a multiday trip.

## QA-04 · Fixed and verified

Search for five San Diego landmarks. backend/cmd/e2e/main.go, frontend/tests/san-diego.spec.ts, testing/user-simulation/regression/personas.mjs.

Use five city-specific test places and support their detail lookup. san-diego.spec.ts passes. Live geographic relevance still requires provider access.

## UX-02 · Fixed and verified

Measure visible itinerary controls at 320px. frontend/app/globals.css.

Increase interactive bounds on narrow viewports. Mobile browser measurement recorded zero undersized controls among 27; keyboard focus outline remained visible. Physical touch not tested.

## UX-03 · Fixed and verified

Edit an activity note and reload before submitting. frontend/components/activity-form.tsx.

Register a browser unload guard only while the form is dirty. san-diego.spec.ts captures the beforeunload prompt and explicitly leaves. This is refresh protection; in-app Cancel discards a draft.

## UX-04 · Fixed and verified

Open walking optimization and inspect the default controls. frontend/components/optimization-dialog.tsx.

Show transit limitations when transit is selected. optimization.spec.ts exercises walk, drive, transit, windows and mobile comparison.

## GAP-01 · Blocked

Register and expire a real identity-provider session. None.

Run staged Clerk authentication with test users. Backend authorization and cross-account reads are covered. Live registration and session expiry remain unverified.

## GAP-02 · Deferred

Keep multiple named alternative schedules for later. None.

Proposed only. Validate demand for named scenarios. Cancellation, generating new alternatives, approval and rejection are implemented.

## GAP-03 · Deferred

Use screen reader, physical phone gestures and a valid live map. None.

Pilot on physical devices and staging providers. Viewport, focus and synchronized markers have browser evidence.

## GAP-04 · Deferred

Find a prior trip among dozens and measure response time under sustained multi-account load. testing/user-simulation/regression/personas.mjs.

Pace standalone persona runs. Keep production limits in place. A synthetic burst returned HTTP 429. No evidence justifies a database or routing rewrite.
