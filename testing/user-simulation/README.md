# Waypoint user simulation

Independent simulated-user audit of Waypoint main at `fa499cd`, December 5, 2026. Start with the [executive summary](EXECUTIVE_SUMMARY.md), [scorecard](FEATURE_SCORECARD.md), [bug report](BUG_REPORT.md), or [machine-readable results](results.json).

## Environment and reproduction

The local Next.js development frontend ran on port 3100, the Go E2E backend on 18080, and isolated PostgreSQL 17 on 55438. The health endpoint returned OK. The QA backend supplied synthetic travelers A and B, place data and routing estimates. The browser sessions used Chrome and the repository's Maps JavaScript fixture. The intentionally unmocked invalid-key run is documented separately. Production credentials and live financial services were outside this audit.

1. Follow the [repository test environment instructions](../../docs/engineering/testing.md) to start the E2E frontend, backend and a disposable database. Use a fresh database for repeatable dashboard state.
2. Install Chrome and Node.js with native TypeScript stripping. In a temporary directory, install `@playwright/mcp@0.0.86` and `@modelcontextprotocol/sdk`. Copy the two scripts from [regression](regression/) into that directory so Node resolves their dependencies.
3. From the repository root run `node /path/to/temp/personas.mjs`. Each persona starts a separate isolated Playwright MCP server. The runner writes screenshots and JSON into this audit directory. Use a disposable checkout to preserve the recorded results.
4. Run `node /path/to/temp/concurrency.mjs http://localhost:3100/trips/TRIP_ID` using a synthetic trip from that run with two scheduled visits. It edits the first activity and races two previews from two tabs.
5. From `frontend`, run `npx playwright test --trace on`. These four **supplemental** existing regressions include API setup and API assertions. Their outcomes are separate from MCP task counts.

## Reading the evidence

Each step records its outcome, observations, elapsed milliseconds and interaction count. Counts include explicit clicks, navigation, fills, selections, or keypresses. Waits and observation are excluded. Failed sequences have unknown partial counts. Timings include automation overhead. Input-to-result search timings and HTTP preview latencies are identified separately. These single-machine samples do not establish production performance. Automated retries used to correct selectors are excluded from final persona counts. No real users participated and human navigation mistake rates were not measured.

The [inventory](FEATURE_INVENTORY.md) predates execution. The [screen audit](FEATURE_ORGANIZATION.md), [roadmap](PRODUCT_ROADMAP.md), individual feature results, [benchmark observations](benchmarks/) and [screenshots](screenshots/) capture execution outcomes. An untested or unavailable capability receives no score on its own.
