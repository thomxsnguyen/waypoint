# F09-performance

**QA-01 · Fixed and verified** Notify mounted maps on authentication failure, clear readiness and allow retry. journey.spec.ts delays authentication failure until after readiness, retries and checks both markers. Invalid-key Chrome run displayed inline recovery and navigated to Discover. The provider can still log a developer-console error.

**QA-03 · Fixed and verified** Explain retry and saved-state safety for preview failures. An unconfirmed apply instead tells the traveler to review the refreshed day. optimization.spec.ts aborts and retries. Unknown apply outcomes intentionally receive different wording.

**GAP-04 · Deferred** Pace standalone persona runs. Keep production limits in place. A synthetic burst returned HTTP 429. No evidence justifies a database or routing rewrite.
