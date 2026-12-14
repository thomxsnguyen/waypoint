# Booking speed, effort and reliability

**14 of 14 Chromium tests passed** on December 14, 2026 in 68.4 seconds. Zero skipped, failed or retried in the measured run. Two earlier failing regressions led to fixes for large organizers and stale itineraries.

## Method

Run from `frontend` with the local test UI and test API running on ports 3100 and 18080.

```sh
QA_RUN=perf-audit npx playwright test audit-performance.spec.ts --workers=1 --project=chromium
```

The [Playwright suite](../../frontend/tests/audit-performance.spec.ts) uses isolated synthetic traveler identities and a fresh trip per case, a local Next.js development build, the Go test API and PostgreSQL. The browser clock used Los Angeles time and each five-day trip used Tokyo time. Other QA workers and development builds shared the machine. Treat these timings as local observations. Gmail and Google identity responses were simulated. The app did the real parsing, matching, approval and saving. No inbox, external map service, model or purchase was needed.

The command produces JSON attachments in the local ignored output file `qa-evidence/runs/perf-audit/results.json`. The suite disables tracing, video and screenshots during profiling to keep recording overhead and fixture contents out of measurements. Percentiles use nearest rank on milliseconds rounded by the test. We show p95 at 20 or more samples and p99 at 100 or more. Small samples and shared-machine contention limit tail estimates.

## Effort from an open Organizer

| Workflow | Measured input | Required manual fields | Automated elapsed time |
|---|---|---:|---:|
| Default Flight | 4 pointer presses, including focus on both fields | 2, name and date | p50 511 ms over 10 |
| Hotel | 4 pointer presses and one native Type selection | 2, name and date | p50 500 ms over 10 |
| Import both from Gmail | 5 button or checkbox activations | 0 typed fields | 973 ms once |
| Rename a saved booking | Edit, fill name, Save changes | 1 changed field | Final save measured below |
| Remove a booking | Remove, confirm Remove booking | 0 | Final confirmation measured below |

The manual tests counted browser pointer-down events for Add reservation, name, date and Save reservation. Playwright filled values directly. Its native select helper changes the hotel type without sending pointer presses. Opening the dropdown and choosing an option with a mouse would usually add two clicks. The times exclude reading, human typing and deciding. Starting at the trip overview adds a navigation action to reach Organizer for manual entry.

The Gmail fixture required Import from Gmail, Connect Gmail, two selections and one approval. Simulated consent was automatic. Four messages yielded one flight and one hotel. A repeated confirmation merged and a newsletter was ignored. First connection through completed search took **436 ms**, and approval through saved status took **58 ms**. Twenty subsequent searches took **49 ms p50, 64 ms p95, 389 ms maximum**. Across all 21 searches the browser made 21 list calls, four full reads and one organizer PUT. None of the repeat searches offered an already-saved row. Blocking the identity script produced an actionable failure after 355 ms and no mail reads or writes. Reloading after service recovery succeeded.

### Usability judgment

These are evaluator counts for the exercised paths, without interviews or observed abandonment rates.

- **One avoidable navigation action** stands between Overview and adding a manual booking. Put Add reservation beside Import from Gmail on Overview.
- **Three decisions can cause confusion.** A hotel user must notice the default Flight type. A manual traveler must infer which date to enter from the generic Date label. A traveler comparing flight types must distinguish the trip clock for manual fields from the airport-local clocks for imported segments. Use Check-in or Departure date on the main form, and identify each clock beside its input.
- **Three points could drive abandonment.** A traveler holding a confirmation has no paste or upload path, a traveler unable to connect Google has to fall back to manual entry, and a traveler with many bookings must scan a long list to find the right one. Offer a text import with review, keep a visible manual fallback at sign-in failure, and provide filtering by date, reference and provider.

## Booking pages at five sizes

Each size used alternating flights and hotels distributed over five dates, starting with a same-day flight. A full Organizer load ended when all expected cards and Add reservation were present. The remaining three columns are single click-to-visible measurements, in order from the first card to its confirmation code, back to every Overview row, and then to all first-day events on Trip planner. All timing columns are in milliseconds.

| Rows | Stored JSON bytes | Four Organizer loads | DOM elements | Detail | Overview | Planner |
|---:|---:|---|---:|---:|---:|---:|
| 1 | 449 | 143, 158, 136, 131 | 189 | 331 | 135 | 157 |
| 10 | 3,038 | 171, 145, 168, 142 | 412 | 328 | 136 | 102 |
| 50 | 14,878 | 241, 267, 525, 278 | 1,392 | 455 | 268 | 280 |
| 100 | 29,679 | 268, 316, 479, 566 | 2,617 | 449 | 346 | 270 |
| 500 | 148,479 | 469, 950, 486, 460 | 12,417 | 500 | 258 | 148 |

The 20 mixed-size Organizer loads took 267 ms p50 and 566 ms p95. The 500-row case produced five observed main-thread tasks of at least 50 ms, peaking at 229 ms. All views remained operable, though the largest list can visibly pause. Consider rendering only the visible part of the list. The four loads plus three navigations per size started 70 Organizer GETs overall. **35 completed and 35 were aborted**, consistently one completion and one abort per view. Completed reads took 11 ms p50 and 44 ms p95. This development-build pattern is consistent with effect cleanup and remount. Check production behavior before estimating duplicate backend load. No write occurred during navigation.

## Changes and live synchronization

Each cycle created, renamed and deleted one temporary booking while a second tab displayed the owner's itinerary. Tests checked the new event, absence of the old title, removal, final revision and exact preservation of other records. Results start when Playwright initiates the final button click and end when the corresponding change appears. They include click readiness, rendering, polling and API time. The planner measurement starts at the same Save reservation action and runs independently.

| Operation | 10 existing, n=20 p50 | p95 | Maximum | 500 existing, n=4 range |
|---|---:|---:|---:|---:|
| Complete manual add, from Add reservation | 511 | 539 | 585 | 910–1,111 |
| Create, from final save | 70 | 79 | 119 | 319–399 |
| Edit, from Save changes | 400 | 420 | 424 | 584–653 |
| Delete, from confirmation | 400 | 420 | 423 | 564–643 |
| New event in already-open planner | 77 | 83 | 199 | 294–313 |

All 72 UI writes completed once apiece. The browser sent the whole organizer on every change. At 10 existing reservations each PUT was 3,038–3,171 bytes and took 17 ms p50 and 29 ms p95 across 60 writes. At 500, each PUT was 148,479–148,610 bytes and took 132–201 ms across 12 writes. A separate API-only case changed 100 references one at a time in a 100-booking trip. All IDs, amounts and the other fields survived. Its 100 sequential request and JSON response cycles took **7 ms p50, 18 ms p95, 26 ms p99, 29 ms maximum**. Consider smaller change requests while retaining revision conflicts and atomic saves.

Chromium's Organizer tab used 8.61, 10.18, 10.69 and 10.94 MiB of JavaScript heap after forced collections at 0, 2, 10 and 20 cycles on the small trip. At 500 rows it used 19.71, 28.07 and 28.13 MiB at 0, 2 and 4 cycles. Growth was largest at startup and slowed. A longer run would be necessary to determine sustained retention.

## Reliability and fixes

- **Large organizers.** Before [the limit fix](../../backend/internal/domain/organizer.go), a normal 500-hotel payload of 38,367 bytes hit the generic 32 KiB limit. A compact 25,477-byte fixture with 500 valid hotels saved, grew to 54,977 bytes after IDs and default fields were supplied, then failed with HTTP 400 even when deleting a row. The `perf-audit-before` regression reproduced the failed deletion. Commit `239ff3b` gave organizers a separate 2 MiB ceiling and checked expanded size. The same deletion and all four browser cycles at 500 now pass. A 2,538,982-byte update returned HTTP 400 with guidance to save fewer items or shorten details. The same suite accepted 24 flight legs and rejected 25. Invalid attempts left the previous document and revision unchanged.
- **Stale itinerary.** Two editors of the same owner's trip worked from the same snapshot. One saved, and the other received HTTP 409 and retained its draft. Retrying after the latest rows loaded preserved both records. The `perf-audit-live-before` regression showed that an open planner still missed the second booking after 3 seconds. Commit `34e79e3` added same-browser owner itinerary refresh. In the final contention test both events appeared exactly once within 55 ms of retry, and reloading took 140 ms. The independent cycle timings above cover repeated changes. Separate devices were outside this measurement.
- **Slow network and repeat submits.** With 50 existing rows and a Chromium network profile of 350 ms latency, 1.5 Mbps download and 0.75 Mbps upload, double-clicking Save reservation disabled the control and issued one PUT. The 51st row's correct Google Maps address link appeared after 941 ms.
- **Expenses.** Disconnecting during a save left the amount in the dialog and the saved organizer unchanged. After reconnecting, a double-click with a 300 ms injected PUT delay produced one write and visible feedback in 821 ms. A $600.30 budget minus $500.10 and $100.20 reached exactly $0.00. Removing the latter restored $100.20, with the first expense and all ten reservations intact after reload. Booking totals do not automatically post expenses. These tests cover a shared trip total entered by the owner. There is no per-person settlement calculation in this flow.
- **Diagnostics.** The measured run contained only expected aborts and the deliberately triggered outage, offline and stale-write responses, with no uncaught page errors. One exploratory run emitted an unattributed JavaScript syntax error during concurrent development edits. It did not recur on the isolated rerun or the final suite. The stale itinerary problem reproduced independently.
- **Unavailable timings.** The booking forms had no airport autocomplete, booking AI extraction, attachment processing or automatic reservation pins. The address-link timing above measures link availability only. The tests never requested external directions or opened Google Maps.
