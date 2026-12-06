# F04-map

**QA-01 · Fixed and verified** Notify mounted maps on authentication failure, clear readiness and allow retry. journey.spec.ts delays authentication failure until after readiness, retries and checks both markers. Invalid-key Chrome run displayed inline recovery and navigated to Discover. The provider can still log a developer-console error.

**GAP-03 · Deferred** Pilot on physical devices and staging providers. Viewport, focus and synchronized markers have browser evidence.
