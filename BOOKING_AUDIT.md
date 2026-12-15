# Waypoint booking audit

> This is the original audit. The [booking guide](README.md#bookings-and-trip-costs) and [regression checks](TESTING.md#reservation-regression) describe subsequent scheduling, import, management and budget changes. The observations and scores below describe the earlier commits.

December 14, 2026 · Local test environment · Main suite at `0a3e464` · Additional checks at `745e108` · Verification at `2556fa3`

**Can a first-time traveler hand over their confirmations and trust the whole itinerary? Only with review.** In a simulated tablet session, four synthetic Gmail messages became a round trip, an Airbnb stay and a restaurant reservation. Selecting those three bookings required **zero typed fields**. The planner generated ten visits over five days. Two of those visits started at 09:00 and 10:15 before the 15:00 arrival in Tokyo. Waypoint now reports that two activities conflict, along with the airport and landing time. The traveler still has to move them. Check-in also coincided with landing, leaving no transfer time.

[Review on tablet](qa-evidence/booking-audit/tablet-review.png) · [Arrival warning](qa-evidence/booking-audit/arrival-review.png) · [Per-provider and field results](qa-evidence/booking-audit/providers.md) · [International routes](qa-evidence/booking-audit/timezones.md) · [Timing and reliability](qa-evidence/booking-audit/performance.md) · [Run evidence](qa-evidence/booking-audit/runs.json)

## Score after fixes

These are evaluator judgments on the exercised tasks. They measure the experience of organizing an already-booked trip. A passing test for a limitation still costs points here.

| Area | Score | Evidence for the score |
|---|---:|---|
| Booking accuracy | 19/25 | All nine route clocks matched the independent fixture checks. The app omits the offset needed for an ambiguous DST hour and has no passenger, ticket or operating-carrier model. |
| Ease of use | 14/20 | Two required entry fields and corrections in Organizer. The trip-first workflow, hidden timing controls, different clocks and lack of paste add effort. |
| Automatic import | 16/20 | 72 of 75 expected synthetic bookings complete. The importer missed translated and bundled confirmations. It cannot read an attachment-only ticket. |
| Itinerary synchronization | 8/15 | Dates, same-browser changes, removal and manual time protection worked. Destination warnings catch some flight conflicts. Airport transfers, automatic map stops, budget posting and rescheduling remain manual. |
| Reliability and recovery | 9/10 | Lost replies, stale writes, 500-row edits, repeated scans and failed sign-in scripts recovered. Unsubmitted drafts depend on browser navigation support. |
| Performance | 4/5 | A 70 ms median final save with ten bookings. At 500 entries one load took 950 ms and a main-thread task took 229 ms. |
| Mobile | 4/5 | Connect Gmail is accessible at 360 px. A 375 px touch viewport recovered from an interrupted save. The long form still takes scrolling and a touch viewport cannot establish physical-device usability. |
| **Total** | **74/100** | The most important remaining issue is planning around imported flight times. |

## Execution and boundaries

**201 distinct Playwright cases, 597 project checks, 595 initially passing and two failing.** Both WebKit failures passed after fixes. The latest observed result for each of the 597 case and browser pairs is a pass. This combines the initial runs and a focused rerun. We did not run all 597 again after the last two changes. No case in this set was skipped or blocked. Three performance cases use Chromium only by configuration. Some checks exercise helpers and API contracts directly.

| Execution | Chromium passed | Firefox passed | WebKit passed | Failed | Skipped | Elapsed |
|---|---:|---:|---:|---:|---:|---:|
| [Main suite](qa-evidence/runs/booking-final/html/index.html) · `0a3e464` | 198 | 195 | 193 | 2 | 0 | 588.30 s |
| [Consent, recovery and carrier links](qa-evidence/runs/booking-links-final/html/index.html) · `745e108` | 2 | 2 | 2 | 0 | 0 | 40.05 s |
| [Gmail unconfigured](qa-evidence/runs/booking-nogmail/html/index.html) · `2556fa3` | 1 | 1 | 1 | 0 | 0 | 5.27 s |
| [Five repetitions of both failures](qa-evidence/runs/booking-repeat/html/index.html) · `2556fa3` | — | — | 10 | 0 | 0 | 18.68 s |
| [Five suites after fixes](qa-evidence/runs/booking-verification/html/index.html) · `2556fa3` | 36 | 36 | 36 | 0 | 0 | 152.47 s |

The last two rows overlap the first. The booking-focused subset comprises **120 cases in 19 files, 359 of 360 checks passing initially and 360 of 360 after verification**. The other 237 checks cover adjacent workflows. The [per-file breakdown](qa-evidence/booking-audit/runs.json) identifies each group. Separate from these totals, the live local model check passed once. Go's race detector recorded 79 top-level passes, 43 subtest passes and zero failures. Two entries skipped were the disabled live Google Routes test and the Redis child entry point when run outside its parent. The parent ran the replica proof. Go vet, Next route type generation, TypeScript, ESLint and the production build passed. The first TypeScript attempt referenced an obsolete generated page path. Regenerating the route types cleared it.

**Real local behavior** included the Next.js application, browser parser, approval and edit controls, Go handlers, database writes, revision conflicts and reads after reload. Each test API server used a disposable PostgreSQL schema. Browser cases had separate traveler namespaces. A second authenticated test identity exercised ownership and sharing.

**Simulated inputs** in the regular suite included Google identity, Gmail responses, the external map script, places and model responses. Email extraction used Waypoint’s actual rules. No model extracted these fields. The five-day planner used a deterministic day specification and local places. The schedule builder, transfer margins and persistence ran as implemented. The final airline-link checks used local responses with a loopback proxy for any unmatched external requests. They verified six exact lookup URLs, the new tab, the noreferrer attribute and the absence of a shortcut for mixed carriers.

**External request during testing.** In an earlier run, the browser reached American Airlines’ public lookup page because a test interception pattern missed the URL. I stopped that run. The GET carried no query string, booking code, passenger details, authorization or referrer. Nothing was submitted. An offline rerun blocked Firefox’s mock as well. The corrected tests use a loopback proxy on all engines and offline mode during the click on Chromium and WebKit. No provider transaction was tested.

**Live checks outside the audit.** Real Google consent and revocation, mailbox recall and provider transactions were excluded by the synthetic-only brief. Clerk sharing with live identities, paid directions and deployed queue delivery were outside the isolated environment. No real inboxes, messages, payments or purchases were used. Reports contain synthetic identities and invented confirmations. Keep raw Playwright recordings local. Network traces can capture test tokens and mock bodies. These runs do not establish that tracing a real inbox would be safe.

## First session before source inspection

I started this audit using visible controls in an empty Chromium account. This was a scripted first-use simulation with prior project familiarity. There were no human subjects. I inspected implementation details after the walkthrough.

1. My trips → Plan your first trip. A combined request with destination, dates, party and a wish to add bookings produced [Planner offline](qa-evidence/booking-audit/blind-intake.png). The test server had no general intake model. This result does not establish a production outage.
2. Entering just Tokyo, choosing the suggested details and using Add bookings first opened [Organizer](qa-evidence/booking-audit/blind-organizer.png). There was no direct booking entry on the empty dashboard and no place to paste a ticket.
3. I opened [Add reservation](qa-evidence/booking-audit/blind-flight.png), left Flight selected, named the route, entered the date and expanded Departure and arrival. I had to interpret the trip clock myself. The default dates were different from my first message.
4. The [saved card](qa-evidence/booking-audit/blind-saved.png) led to [details](qa-evidence/booking-audit/blind-details.png). Manage reservations returned me to Organizer. At that point there was no edit action. [Trip planner](qa-evidence/booking-audit/blind-day.png) showed the 11:15 takeoff. The external map was blocked during this walkthrough. A [local recording](qa-evidence/runs/booking-blind/video.webm) is retained.

## Eight traveler journeys

| Scenario and persona | Executed result | Remaining effort or limitation |
|---|---|---|
| 1 · A, wants everything organized | One simulated consent, one list, four message reads, three approvals and no typed booking fields. Both flight numbers, the stay address, six guests, four nights, USD 540 and the 10:00 meal survived. Two visits per day. The meal had at least 15 minutes clear on both sides. | The fixture supplied the trip and Gmail results. Human reading, consent and choosing the correct trip take additional time. Two early visits need correction. |
| 2 · D, international | LAX → NRT next day, check-in 15 minutes later, four nights in Tokyo, rail on leap day, two Osaka nights, KIX → SFO. Verified the eight days, checkout order, both airlines and unchanged dates in another zone. | The flight used Gmail. The hotel and rail setup used the local API. No rail-specific editor. |
| 3 · C, six-hour delay | Edited an imported arrival from 15:00 to 21:00. The same ID, confirmation, other fields, lodging and itinerary survived reload. Two early activities were flagged. | Appointments stay fixed. No proposed replacement times or carrier tracking. |
| 4 · F, repeated confirmation | Added a manual flight, searched original and forwarded copies with the same code, then reloaded and authorized again. One saved row remained. | No upload action. Separate blank-code bookings may be intentional. Lost-reply retries within one form have their own identity. |
| 5 · E, group of six | A trip labeled for six people held two arrivals, 08:15 and 16:45, two rooms with different codes and four day links. USD 1,200 minus 215.15 and 189.95 left 794.90. A different owner received 404. | A group label and guest count cannot assign six individual tickets or split expenses. Reservations are private to the owner. |
| 6 · C, wrong trip | Used All bookings to save the Tokyo stay to Osaka with identical dates. Switched trips, imported to Tokyo, checked all fields and removed the Osaka copy. Final counts were zero and one. | No direct move, destination lock or atomic transfer. Verify the replacement before removing the first copy. |
| 7 · F, interrupted | Dismissed Back and refresh prompts, then saved the retained form. Explicit discard worked. Reloaded a stalled import, recovered from 401, deselected and approved. Interrupted the PUT before and after commit in a 375 px touch viewport. Each retry left one row. | Closing the dialog, confirming discard or losing the tab can still lose unsubmitted work. No drafts written to persistent browser storage. |
| 8 · C, cancellation | Removed the old flight with confirmation, added a different carrier, changed checkout and address, verified three nights and the updated Maps link. Plan open days kept existing stops and expenses unchanged. | Local removal does not cancel a provider booking. Existing days are preserved, so this is not automatic replanning. |

Journey evidence comes from [the traveler suite](frontend/tests/audit-journeys.spec.ts), [draft tests](frontend/tests/audit-draft.spec.ts) and [international itinerary](frontend/tests/audit-zones.spec.ts). Persona B also exercised incorrect overnight times, missing dates, editing and the airport searches below.

### Tablet journey timing

One automated measurement per engine starts at the open Organizer and includes review and selection. The last column also includes plan generation, UI checks, database readback and screenshot capture. It excludes creating the trip, human reading time and real OAuth. All three runs retained all three bookings unchanged. All three also produced the same two early visits.

| Browser | Through import | Through plan checks |
|---|---:|---:|
| Chromium | 969 ms | 1,276 ms |
| Firefox | 1,234 ms | 1,682 ms |
| WebKit | 1,028 ms | 1,396 ms |

[Local tablet video](qa-evidence/runs/booking-final/results/audit-journeys-A-scenario--57e03--to-a-planned-five-day-trip-chromium/video.webm) · [Local trace](qa-evidence/runs/booking-final/results/audit-journeys-A-scenario--57e03--to-a-planned-five-day-trip-chromium/trace.zip)

### Live local planning check

In a separate [Chromium check](frontend/tests/booking-day.live.ts) at `6532ac2`, I used the local Ollama model `qwen2.5:1.5b` on CPU for the day request, two synthetic venues and the real Go scheduler. All three trip-clock reservations survived the plan and reload unchanged. An inbound flight ran 07:00–10:00, lunch 11:30–12:30 and hotel check-in was at 13:30. The two 60-minute visits started at 10:15 and 13:45. The next day remained empty. The plan button through HTTP 204 took 14,295 ms on this one run. The local inference endpoint received one successful generation request. The model interpreted the planning request. The scheduler enforced reservation times. This does not test AI extraction of confirmations or airport-local schedule blocking.

```json
{"planMs":14295,"unchangedBookings":3,"visits":["10:15","13:45"]}
```

## Feature inventory and coverage

**44 implemented workflows identified and exercised**, including the optional server job path. A workflow is one independently usable action or system behavior, grouped with its related controls, validations and states. A workflow can have limits even when its tests pass. Unavailable product capabilities are listed separately. This count does not treat each airline, button label, error string or viewport as a separate feature.

Test names in the last column refer to files under [frontend/tests](frontend/tests) with the suffix `.spec.ts`. `Go` indicates direct handler, store or domain tests. `Mock` means at least one upstream response was supplied by a fixture. `Link` means the destination was checked without using a provider account.

| ID | Surface or operation | Exercised boundary | Evidence |
|---|---|---|---|
| 01 | Onboarding | New trip, skip suggested changes, Add bookings first and return to planning | Walkthrough, ease |
| 02 | Trip Overview | Your bookings, no rows, sorted rows, provider icons, stay/flight summaries, links to detail and Organizer | booking-layout, gmail-flights |
| 03 | Organizer | Open from trip, loading, retry, empty state, date order, long and international text | organizer, booking-qa |
| 04 | Switch trip | Owner list, name and start date, All trips, same dates, no cross-trip writes | organizer, audit-journeys |
| 05 | Add reservation | Open modal, title, Type, name, Date, optional address and reference, save and close | booking-qa, audit-recovery |
| 06 | Flight manual times | Departure and arrival disclosure, takeoff, arrival day and time, missing times, overnight validation | booking-qa, audit-recovery |
| 07 | Stay manual times | Check-in, checkout day and clock, invalid date guidance, edit and reload | booking-qa, audit-journeys |
| 08 | Other reservation types | Rental, meal, activity and Other, optional start/end, reversed times | booking-qa, audit-journeys |
| 09 | Saved corrections | Edit button, fixed type, Save changes, stable links and provider metadata, edited flight legs | audit-recovery, audit-journeys |
| 10 | Manual duplicates | Repeated name/date/code, normalized references, distinct room codes, double submission | audit-recovery, audit-performance |
| 11 | Dirty draft | Back and refresh confirmation, cancel, discard, subsequent clean navigation | audit-draft |
| 12 | Delete in Organizer | Remove, Escape, Cancel, confirm, sorted row, surviving rows and itinerary | audit-recovery, organizer, audit-journeys |
| 13 | Delete in Overview | Keep booking, confirm and stale deletion conflict | booking-layout |
| 14 | Detail page | `/trips/:trip/bookings/:id`, load, Try again, stale URL, Your bookings and Manage reservations | booking-qa, booking-layout |
| 15 | Property details | Address, guests, total, duration, estimated dates and hidden missing values | booking-layout, gmail, audit-providers |
| 16 | Ticket details | Leg order, provider and airline, dates, 24-hour clocks, cabin and seat | gmail-flights, audit-zones |
| 17 | Confirmation code | Visible code, Copy code, clipboard success and manual fallback | booking-qa |
| 18 | Provider actions | Official reservation, Airbnb Trips fallback, Manage flight, unknown or mixed carrier, untrusted domains | Link · gmail, gmail-flights, stay-providers, audit-actions |
| 19 | Directions | Encoded address on Organizer and detail, target and query after address change | Link · booking-layout, organizer, audit-journeys |
| 20 | Original email | Find in Gmail and missing-schedule Find ticket in Gmail | Link · booking-layout, gmail-flights |
| 21 | Gmail panel | Overview and Organizer, open, close, reopen, disabled buttons and browser-only review | Mock · booking-qa, gmail |
| 22 | Missing configuration | Connect absent and Manage reservations → manual entry | unconfigured.case.ts |
| 23 | Consent | Connect, denial, dismissed popup, expired session, reconnect, no provider error body | Mock · audit-recovery, audit-journeys, booking-qa, audit-actions |
| 24 | Identity script outage | Disabled control, no reads, retry on reopen and after reload | Mock · audit-performance, booking-qa |
| 25 | This trip | Destination, additional places, nearby aliases, airports, promotion filtering and body search query | Mock · gmail, gmail-flights |
| 26 | All bookings | Cross-destination, past and future dates, blank and keyword search, exact code lookup | Mock · gmail, audit-journeys |
| 27 | Stays | Provider suggestions, selecting a hint and keeping the filter, name and sender variants | Mock · gmail, stay-providers |
| 28 | Flights | Airport, place, airline and code queries, keyboard, clear, edit and outside-trip date hints | Mock · audit-zones, gmail-flights |
| 29 | Message discovery | Multiple pages, empty intermediate page, over 30 messages, subject filtering, repeat cache | Mock · gmail, gmail-recovery |
| 30 | Search interruption | Stop, pause, resume, partial rows, expired grants, refresh during search | Mock · gmail, gmail-recovery, audit-journeys |
| 31 | Failures and quota | 401, 403, 429, server failure, empty/truncated JSON, stalled reads, backoff, reset | Mock · gmail-flights, gmail-recovery, audit-recovery, audit-actions |
| 32 | Message decoding | Plain text, HTML, structured flight data, MIME alternatives, forwarded chains, malformed and unsupported parts | Mock · audit-providers, flight-details, priceline-flight |
| 33 | Filtering and grouping | Promotions, policy vs cancellation, replies, same code from separate senders, boarding passes and distinct people | Mock · audit-providers, gmail, gmail-flights |
| 34 | Review controls | No selection, check, uncheck, Edit details, name/type/date/reference, estimated or pending dates and leg times | Mock · booking-qa, audit-zones, audit-journeys |
| 35 | Approval | Import selected count, single and batch persistence, no save on close, conflicts and saved matching | Mock · booking-qa, audit-journeys, gmail |
| 36 | Refresh from Gmail | Enrichment, no match, ambiguous match, retention of custom titles and corrected leg times | Mock · gmail, booking-qa, audit-zones |
| 37 | Day list | Arrival, takeoff, connections, transit, check-in/out, previous/next days and detail links | audit-zones, reservation-schedule |
| 38 | Automatic planning | Plan open days, Plan this day, preserve filled days and timed reservations, airport warnings | Mock · audit-journeys, reservation-schedule, Go · local model in booking-day.live.ts |
| 39 | Suggestions and assistant | Failed, delayed and retried activity suggestions, confirmation, stale preview, no private code in fixture prompt | Mock · booking-qa, Go |
| 40 | Budget and expenses | Set, edit, cancel, reset, add, remove, category totals, overage, exact cents and offline recovery | booking-qa, audit-performance |
| 41 | Persistence and validation | Private organizer GET/PUT, stable IDs, malformed data, maximum sizes, atomic rejects, reload | Go, audit-performance |
| 42 | Contention and recovery | Stale revision, retained draft, lost commit reply, duplicate clicks and live update to owner itinerary | audit-journeys, audit-performance |
| 43 | Access control | Other owner 404, shared editor/viewer boundaries, private booking links and no private organizer fetch | trip-sharing, audit-zones, Go |
| 44 | Optional background import | Legacy route redirect, authenticated job request, retry, replay, separate message, stable detail ID | background-jobs, Go with fake subject reader |

### Storage and API inventory

- The owner’s browser imports only selected fields through `GET/PUT /api/v1/trips/{trip}/organizer`. A single versioned JSONB document in `trips.organizer` holds budget in cents, expenses, reservations, packing and destination lists. The [store](backend/internal/store/organizer.go) checks owner and `organizer_revision` in the update. A stale version gives 409. Other owners receive 404. The server checks IDs, duplicate source hashes, required lists, label limits, dates, provider details and leg limits. Deleting a row writes a new document. Packing and destination data are not separate reservation systems.
- `GET /api/v1/trips` supplies the picker. The trip and `/days` supply date context and activities. Day links derive from reservations, so adding or deleting a booking does not copy or erase ordinary activity rows. Same-browser successful saves notify the owner's open planner to reload via BroadcastChannel. Other editors keep their version checks. Cross-device refresh of private bookings was not demonstrated.
- `POST /api/v1/trips/{trip}/days/{day}/generate-plan` uses a [minute mask](backend/internal/domain/reservation_times.go) for trip-clock appointments. `POST …/days/{day}/assistant` previews, `POST /api/v1/days/{day}/assistant-plan` applies, and activity PATCH can enforce the reservation check. The [integration test](backend/internal/httpapi/reservation_planning_test.go) checks a stale approval, rollback and replay. The invitation/live itinerary path does not grant access to private reservation data. `GET/POST …/suggestions` and `POST /api/v1/planner-chat` support planning, not email extraction.
- The interactive Gmail path uses an in-memory read-only grant, message list and per-message metadata/full reads. A parsed cache is tied to the current grant. Closing the review is not revocation. Reload clears the in-memory grant. There is no Disconnect or Revoke button, so stopping synchronization by revocation is untested. The outage recovery flag contains no access token. No folder-wide background sync was observed. The separate optional `GET/POST /api/v1/trips/{trip}/jobs` path accepts an explicit message ID, category, date and request UUID. The [worker](backend/internal/jobs/work.go) locks the trip, checks `imported_messages`, obtains the subject and updates the organizer and revision in its transaction. [TestWorkerRecoveryAndIsolation](backend/internal/httpapi/jobs_test.go) invoked the runner with a simulated subject lookup, including failure followed by retry. External queue delivery and actual Gmail permissions remain unverified.

## Accuracy, providers and unsupported fields

The [provider matrix](qa-evidence/booking-audit/providers.md) is the field-by-field appendix to this audit. It lists 31 airlines, 15 third-party flight platforms, 19 lodging providers, seven special cases and three unsupported expected reservations. The [fixtures](frontend/tests/audit-providers.fixtures.ts) and [scorer](frontend/tests/audit-providers.spec.ts) compare independent expected fields against the data read back after import. Count each example once across browsers. These templates establish parsing behavior on known inputs only. They cannot predict provider compatibility or the probability of finding a real booking in Gmail.

| Sample | Complete records | Correct fields |
|---|---:|---:|
| Same 65 provider examples before fixes | 42/65 | 812/853 |
| Direct flights after | 31/31 | 434/434 |
| Travel agency flights after | 15/15 | 210/210 |
| Stays after | 19/19 | 209/209 |
| Additional cases | 7/7 | 49/49 |
| Bundled flights and Spanish-only stay | 0/3 | 3/21 |
| **All after** | **72/75 (96%)** | **905/923 (98.05%)** |

- 74 synthetic messages represented 75 expected reservations. The UI offered 73 rows. One email contained two independent flight codes. Only the first basic record survived, missing the leg. An unstructured Spanish stay was missed. Of 923 checks, 18 were missing (1.95%) and zero were wrong. Thirteen blanks were intentional. Excluding these gives 892 correct of 910 expected nonempty values. A partial record fails complete accuracy. The negative and duplicate sets were scored separately.
- All five repeats were suppressed and all six distinct identities survived, or 11/11 correct duplicate decisions in this fixture. Zero of 11 negative controls were offered. An independent repeated search performed 21 list calls, four full reads and one organizer write. These measurements cover grouping, parsing and persistence. The Gmail mock returns prescribed IDs, so query matching is assessed by inspecting the outgoing query. Ranking and live recall are unknown.
- **Flight fields exercised** include category, booking provider, marketing airline, flight number, reference, IATA pair, both dates and local clocks, seat, cabin and missing values. The Priceline, code-share, multilingual and forwarding examples include domestic, international, one-way, round-trip, separate codes, multiple passengers, connections and changed schedules. A shared code and flight can collapse two passenger tickets into a single leg. Expedia can be the provider and American the marketing carrier. An operator such as SkyWest and the referring search platform have no separate fields. Google Flights, Skyscanner and Kayak search notices were rejected.
- **Stay fields exercised** include property, address, provider, reference, both dates and times, computed nights, guests, original link and price with currency as text. The matrix covers all requested accommodation styles through Hotel or Airbnb, including apartments, hostels, vacation rentals, resorts, multiple rooms and camping. Two different room references persisted. The UI lacks dedicated room quantity/type, coordinates, host/contact, tax breakdown, payment state, cancellation terms and instructions. It cannot infer missing room assignments from a guest count.
- **Unavailable import methods** include pasting a confirmation, uploading a PDF or screenshot, image recognition, attachment reading and AI email extraction. Empty, corrupt, PDF, screenshot and archive email parts were negative controls. No standalone upload or OCR path exists to time or score. The app lacks a passenger-to-ticket list, full airport name field, separate operating carrier, terminal, gate, baggage, flight duration, booking status, attachment and free-form reservation notes. There is no dedicated flight fare or currency field. A generic text total is not an accounting ledger.
- **Corrections and uncertainty.** A year inferred from a subject is marked estimated. Missing dates can remain pending on imported records. A user can fix a name, type, date, reference and supported times during review. In Organizer a saved booking's type is fixed. A rescan or refresh can fill missing details but does not track live delays, automatically cancel old reservations or guarantee that a newer confirmation supersedes an old one. Stale cancellations, a wrong destination and same-looking room or passenger cards still need review.

## Time zones and dependent views

The [route table](qa-evidence/booking-audit/timezones.md) shows the local dates and times. The [route fixtures](frontend/tests/audit-zones-data.ts) supply the UTC offsets. All nine pairs matched on import and reload. The independent calculations gave LAX–HND 750 minutes, HND–LAX 585, LAX–JFK 320, JFK–LHR 400, LHR–CDG 60, SFO–SIN 1,030, LAX–HNL 350, HNL–AKL 560 and ICN–SGN 330. The tests used the fixture offsets plus Node’s IANA clock checks. The product stores local calendar dates and clock text. Elapsed minutes are a test calculation. A fall-back hour cannot be uniquely reconstructed from saved data.

- Spring and fall DST, earlier arrival dates, red-eye, leap day, date-line jumps, month and year boundaries, a two-layover route and a long stopover were exercised. Kathmandu, Auckland and New York browser zones viewed Tokyo trips. The owner re-opened a Japan trip from London and Honolulu. A viewer in Honolulu saw matching calendar days but no private bookings.
- Flight search accepts literal text. Fifteen inputs covered LAX, lax, Los Angeles, the full airport name, Tokyo, HND, NRT, New York, NYC, San Fran, Ho Chi Minh City, SGN, a misspelling and two malformed codes. ArrowDown, Enter, editing and clearing were exercised. The app provides a stay-provider list and expands some city names for Gmail. There is no selectable airport autocomplete, typo disambiguation or autocomplete latency to measure.
- Trip-clock manual flights can block time across dates. A stay protects the check-in and checkout appointments individually. A timed meal kept the generated morning visit clear of its start by 15 minutes. The same margin is used for simple transfers. No live airport transfer estimate is calculated.
- Imported flight legs are different. The itinerary checks displayed clocks at airports associated with the main destination using the existing local city index. It flags activities starting before landing or ending after takeoff, including after a six-hour change. It ignores unrelated airports. This is a possible-conflict warning. Ambiguous city names, the wrong trip time zone, connections, multiple cities and travel to the airport require review. The scheduler still lacks absolute flight instants.
- A reservation address opens an encoded Google Maps search. The updated address replaced the old one after editing. No automatic airport or lodging pin, stop insertion, address-based route recalculation, posting of booking totals, foreign-exchange conversion or passenger settlement exists. A separately recorded expense stays until explicitly removed. Map availability here means link readiness, not map rendering or route quality.

## Confirmed defects and changes

Priority reflects the consequence in these scenarios. The earlier failures are retained even after a later pass.

| Impact | What went wrong | Verified change and local evidence |
|---|---|---|
| P0 | Organizer immediately deleted a saved reservation on a single click. | `0ff9666` introduced confirmation, Cancel and Escape. The same row survives a canceled action. [Before](qa-evidence/booking-audit/delete-before.png) · [failed run](qa-evidence/runs/booking-blind-red/html/index.html) |
| P0 | A compact 500-row organizer grew from 25,477 bytes to 54,977 bytes after IDs and defaults. Deleting even one then hit the generic 32 KiB limit. | `239ff3b` checks the expanded document and allows 2 MiB on the private organizer endpoint. Removing one saved 499. Oversized updates left the prior revision unchanged. [Before](qa-evidence/runs/perf-audit-before/html/index.html) |
| P1 | A reply lost after commit led to two records when retrying a manual save without a code. | `5e2a3b4` reproduced two rows. `ff3da4d` gives each draft an ID and verifies saved fields after a conflict. One row after retry both before and after commit, 6/6 across engines. [Failure trace and counts](qa-evidence/runs/booking-mobile-red/html/index.html) |
| P1 | A second worker email changed the first detail ID because the fallback key depended on document revision. | `90b2f3b` reproduced it. `a21c6db` persists previous IDs and assigns a fresh one on creation. Duplicate jobs, repeated messages and an unrelated second message passed the Go test. |
| P1 | The open owner itinerary missed writes from another tab. A stalled Gmail response could leave a search stuck. | `34e79e3` added a reload signal without reservation contents and a 30-second deadline through body reading. Resume kept the pending request. [Stale tab](qa-evidence/runs/perf-audit-live-before/html/index.html) · [recovery](qa-evidence/runs/audit-timeout-fix/html/index.html) |
| P1 | WebKit reused a failed Google identity script on reload. Connect remained disabled after service recovery. | `58d9a12` recorded the attempts. `e84a506` requests a fresh URL on explicit retry after a load failure. Panel reopen and reload passed 6/6 with simulated identity. [Before](qa-evidence/runs/booking-volume-webkit/html/index.html) · [After](qa-evidence/runs/booking-identity-both/html/index.html) |
| P1 | Missing or misleading carriers, day-first dates and yen totals affected the provider matrix. | `241065b` corrected the same 65 samples from 39 omissions and two errors to 853/853 fields. [Breakdown](qa-evidence/booking-audit/providers.md) |
| P1 | A checkout day appeared as guests, “Check-in” became a reference, unrelated stays merged and a canceled stay was offered. | `005e126` reproduced the failures. `05bab0f` tightened matching and extraction. [Before](qa-evidence/booking-audit/cancelled-stay-before.png) · [After](qa-evidence/booking-audit/cancelled-stay-after.png) |
| P1 | A cancellation policy hid an active stay. A labeled restaurant date and time disappeared. | `23ffcea` reproduced the losses. `da7d9d4` retained the stay and the 10:00 reservation. |
| P1 | The date between takeoff and landing was empty. The return day showed the outbound airline and listed an 08:45 checkout after a 16:40 departure. | `00fc711` and `dfb05d3` show intervening travel, use the leg's carrier and order by first local event. [Empty leap day](qa-evidence/booking-audit/flight-day-before.png) · [In transit](qa-evidence/booking-audit/flight-day-after.png) · [Return before](qa-evidence/booking-audit/return-day-before.png) · [Return after](qa-evidence/booking-audit/return-day-after.png) |
| P1, partial | The planner offered visits before arrival, and the generic warning did not identify them. | `0a3e464` explains the gap before planning and reports the number of affected activities at a matched destination. Automatic avoidance remains open. [Delay before](qa-evidence/booking-audit/delay-before.png) · [Warning](qa-evidence/booking-audit/arrival-review.png) |
| P1 | A changed form silently disappeared on Back or reload. A canceled Back in WebKit could skip history on the next attempt. | `87dc571` and `2ffbbae` guard supported navigation and restore WebKit history. [Two original failures](qa-evidence/runs/draft-before/html/index.html) · [Nine checks](qa-evidence/runs/draft-verify/html/index.html) |
| P2 | Correcting a saved booking required deleting it. Manually repeating a code could duplicate a reservation. | `0ff9666` added editing and a guard on the same name, date and booking identity. Distinct room references still pass. [Recovery checks](frontend/tests/audit-recovery.spec.ts) |
| P2 | At 360 × 900, Connect Gmail extended to y=901 under navigation beginning at y=855. | `b03fb65` scrolls the newly opened review into view. Direct hit-testing and clicks passed on all engines. [Before](qa-evidence/booking-audit/mobile-connect-before.png) · [After](qa-evidence/booking-audit/mobile-connect-after.png) |
| P2 | A legacy places link sent a streamed HTML 200 response before redirecting. WebKit intermittently raised an error in React's development performance measurement. | [Reproduced 200](qa-evidence/runs/booking-legacy-red/html/index.html) in `b17a918`. A GET handler at `2556fa3` redirects with 307 before rendering. The test also follows the link and checks the target heading. Five successive WebKit passes. |
| Test isolation | Leaving the trip list during the mock Tokyo thumbnail request could surface a WebKit cross-origin error in the page load test. | `2556fa3` waits for the mocked photo response to finish before timed navigation. The 50-row test passed five times on WebKit. This did not establish a production photo-fetch defect. |

## Usability and performance

The [performance appendix](qa-evidence/booking-audit/performance.md) gives the exact sample sizes, steps and raw load times from the dedicated local Chromium run. Its 14 cases passed. Machine load and development builds affect these numbers. No extraction, load or booking latency here measures real providers.

**From an open Organizer**, adding a flight took four pointer presses, including focusing the two required fields, name and date. A hotel also required one native type selection. Playwright selected the option directly. Opening a dropdown and choosing an option with a mouse can add two clicks. Median automation times over ten runs each were 511 ms for Flight and 500 ms for Hotel. Reference, address and timing controls were optional. Saving a correction used Edit, one changed field and Save changes. A missing confirmation number remained blank. A saved code was one detail page away, with clipboard and manual copy paths.

Importing a flight and hotel took five activations, zero typed fields and 973 ms in one mocked workflow. The first search took 436 ms. Twenty more searches took 49 ms p50 and 64 ms p95. Real consent, finding the right message and deciding whether the dates are right would take extra time. Authorization failures, unavailable service and a removed email did not alter the organizer.

| Local operation | Samples | p50 | p95 | p99 |
|---|---:|---:|---:|---:|
| Organizer load, four runs each at 1, 10, 50, 100 and 500 bookings | 20 | 267 ms | 566 ms | — |
| Create, final click to visible change with 10 existing rows | 20 | 70 ms | 79 ms | — |
| Edit, final click to visible change | 20 | 400 ms | 420 ms | — |
| Delete, confirmation to visible change | 20 | 400 ms | 420 ms | — |
| Saved booking appears in a second owner planner tab | 20 | 77 ms | 83 ms | — |
| Sequential API updates with 100 bookings, no UI | 100 | 7 ms | 18 ms | 26 ms |

- At 500 reservations, four loads took 460–950 ms. The page had 12,417 DOM elements and a main-thread task lasted 229 ms. The list stayed operable. Seventy Organizer reads during navigation produced 35 completions and 35 aborts. Check a production build before inferring duplicate database work from that development behavior. Each of 72 UI writes completed once.
- After forced collection, heap grew from 8.61 to 10.94 MiB over 20 small-trip cycles and 19.71 to 28.13 MiB over four large-trip cycles. Growth slowed after startup. This sample cannot rule out longer-term retention.
- On a 350 ms latency profile a double submission produced a single write. The new address link appeared in 941 ms. External map rendering, airport autocomplete, file processing and AI extraction have no timings here.
- **One avoidable step** was navigating from Overview to Organizer for manual entry. **Three confusing decisions** were finding Hotel under the default Flight option, interpreting the generic Date field, and choosing the right clock. **Three possible abandonment points** were the missing paste/upload option, failed Google sign-in and finding a booking in a long list. These are evaluator observations. No abandonment rate was measured.

## What to improve next

1. **Keep visits out of flight windows.** Retain the offset or time zone at both endpoints when the confirmation supplies it. Translate known travel windows to the trip clock and ask for clarification if an ambiguous hour matters. Offer to move only the conflicting activities, show the transfer margin and preserve fixed reservations until the user approves.
2. **Shorten first use.** Put Add reservation next to Import from Gmail on Overview, show the manual fallback on connection failure, use Departure date or Check-in date and label each clock. A paste-and-review option would help users with no Gmail access.
3. **Make corrections safer.** Show the trip beside the final import button and warn if neither place nor date matches. Add a move action, visible airline or provider, last digits of the code for similar rows, and a way to flag a cancellation without destroying the original record. Keep owner-only details private.
4. **Expand parsing deliberately.** Test independent codes in one email, translated confirmations and separate passenger tickets against new held-out examples before claiming broader coverage. Add a clear way to end mail access. Show which missing fields need checking.
5. **Reduce large-list cost.** Start with date, reference and provider filters. Measure rendering only visible cards and updating smaller parts of the document while retaining conflict detection.

## Evidence and reproduction

The main suite logged 3,651 network diagnostics, including 3,504 that matched abort or cancellation patterns, 82 console errors and two uncaught exceptions. Exceptions fail the case. The 108-check verification recorded 1,109 network diagnostics, 1,073 matching abort or cancellation patterns, 19 console errors and zero uncaught exceptions. The Firefox cross-origin and WebKit internal resource messages in verification came from the offline expense test. The other console messages were failed requests or HTTP errors. These runs deliberately injected stale versions, outages, disconnections and unavailable resources.

**Investigation history.** Early overlapping development runs yielded [298/303](qa-evidence/runs/booking-adjacent/html/index.html) and [267/270](qa-evidence/runs/booking-main/html/index.html). They included a throttled load, navigation and development-script errors, a Firefox 31-record timeout and WebKit image and sign-in failures. [Nine focused checks](qa-evidence/runs/booking-recheck/html/index.html) passed on rerun. The identity issue also reproduced in isolation and was fixed. The two later main-suite failures are described in the defect table. The legacy redirect failed [one of three unchanged attempts](qa-evidence/runs/booking-final-retest/html/index.html) before the fix. The first airline isolation experiment was stopped with two passes, one failure and three skipped. Offline mode then passed five of six. All six passed with the local proxy. The live-model harness initially rewrote HTTP calls while the UI used the regular server for live updates. It failed to display its seeded reservations. Pointing the whole test frontend to port 18081 resolved the setup mismatch. These attempts are excluded from the 597 unique checks.

Large reports, traces and recordings stay under the ignored `qa-evidence/runs/` directory in this checkout. Portable screenshots and [aggregate counts](qa-evidence/booking-audit/runs.json) are in Git. The 27 traveler trace archives passed ZIP integrity checks. All 27 journey videos and the blind-session video loaded a first frame in Chromium. The dedicated performance cases turn off browser recordings to reduce overhead. The diagnostics fixture captures page exceptions and console errors on the main page and failed requests in the context. A deliberate failure, cancellation or error response can generate a network diagnostic even when the recovery check passes. No automatic Playwright retries were enabled.

Run these commands from the repository root in a disposable test environment. The credentials below belong to the temporary containers. Keep ports 3100, 18080, 55439 and 56389 free. Use [the setup guide](TESTING.md#reproduce-the-regression) for platform prerequisites. The real Gmail client and personal databases are unnecessary.

```sh
docker run --rm -d --name waypoint-booking-audit-pg -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD=proof -e POSTGRES_DB=waypoint_test postgres:16-alpine
docker run --rm -d --name waypoint-booking-audit-redis -p 127.0.0.1:56389:6379 redis:7-alpine
export TEST_DATABASE_URL='postgres://postgres:proof@127.0.0.1:55439/waypoint_test?sslmode=disable'
export TEST_REDIS_URL='redis://127.0.0.1:56389'
export NEXT_TELEMETRY_DISABLED=1
(cd frontend && npm ci && npx playwright install chromium firefox webkit ffmpeg)
docker exec waypoint-booking-audit-pg pg_isready -U postgres -d waypoint_test
(cd backend && go test -race -count=1 ./... && go vet ./...)
(cd frontend && npx next typegen && npm run typecheck && npm run lint && npm run build)
(cd frontend && QA_RUN=recheck npm run test:e2e -- --workers=3)
(cd frontend && QA_NO_GMAIL=1 QA_RUN=recheck-nogmail npm run test:e2e -- --workers=2)
node testing/qa/results.mjs recheck recheck-nogmail
(cd frontend && npx playwright show-report ../qa-evidence/runs/recheck/html)
```

Quit the report viewer before running these focused checks. Use a fresh run label to keep earlier evidence. The regular suite now includes the six additional consent and airline-link checks.

```sh
(cd frontend && QA_RUN=confirmations npm run test:e2e -- /audit-providers.spec.ts /audit-actions.spec.ts /audit-journeys.spec.ts /audit-zones.spec.ts)
(cd frontend && QA_RUN=recovery-check npm run test:e2e -- /audit-draft.spec.ts /audit-recovery.spec.ts /audit-zones-mobile.spec.ts)
(cd frontend && QA_RUN=timings npm run test:e2e -- /audit-performance.spec.ts --workers=1 --project=chromium)
```

For the optional local model check, keep the test database running and follow the [local Ollama setup](TESTING.md#optional-local-integration-checks) through starting the generation-only proxy and the E2E API on port 18081. Use this frontend command for this probe. It points HTTP and live updates at the same isolated API. Start the frontend and probe in separate terminals.

```sh
(cd frontend && WAYPOINT_E2E=1 NEXT_PUBLIC_API_BASE_URL=http://localhost:18081 NEXT_PUBLIC_MAPS_BROWSER_API_KEY=test-key NEXT_TELEMETRY_DISABLED=1 npm run dev -- --port 3100)
(cd frontend && node tests/booking-day.live.ts)
```

Stop the optional foreground processes and proxy if started, then remove the two audit containers with `docker stop waypoint-booking-audit-redis waypoint-booking-audit-pg`.
