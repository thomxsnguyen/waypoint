# Flight dates and international itinerary audit

[Playwright suite](../../frontend/tests/audit-zones.spec.ts) · [Synthetic fixtures](../../frontend/tests/audit-zones-data.ts)

Run against the local Next.js E2E server on 3100 and Go test API on 18080, with the test database, simulated Google authorization and Gmail responses, and no personal inbox access. From the repository root run

```sh
cd frontend
QA_RUN=zone-audit npx playwright test 'audit-zones.spec.ts' --workers=1
QA_RUN=zone-redo npx playwright test 'audit-zones.spec.ts' --workers=1 --project=webkit -g 'undated|literal searches'
QA_RUN=zone-mobile npx playwright test audit-zones-mobile --workers=1
```

The suite uses the real browser extractor, Gmail review controls, API writes, reloads, reservation details and itinerary links. Flight import tests feed synthetic JSON-LD confirmations. The leap-day regression and the scenario 2 accommodation and rail setup use the local Organizer API. Results describe these fixtures only. No live airline, Gmail, ticket purchase or AI model was used.

Chromium, Firefox and WebKit covered ten distinct cases, producing 30 case and browser pairs before reruns. The nine date and search tests per engine produced 26 passes and one failure in 3.6 minutes. The WebKit diagnostics fixture reported an access control error for `__nextjs_original-stack-frames` in the undated test. That test and the airport search test passed unchanged on WebKit rerun (2/2 in 32.3 seconds). The separate [mobile check](../../frontend/tests/audit-zones-mobile.spec.ts) passed on all three engines (3/3 in 39.7 seconds).

## Time-zone evidence

The route checks compare dates and local times in the saved reservation and rendered details against the IANA zone at each fixture instant using Node’s Intl. A second check combines the saved local dates and times with the **original fixture offsets** and compares elapsed minutes against predetermined values. These are test calculations. Waypoint does not display elapsed flight duration or store the offset needed to distinguish the two occurrences of 01:30 on a fall-back day.

| Synthetic leg | Departure local | Arrival local | Elapsed | Case |
| --- | --- | --- | ---: | --- |
| LAX → HND | Jan 31 2028 11:00 | Feb 1 16:30 | 750 min | Overnight, month change |
| HND → LAX | Feb 2 2028 00:15 | Feb 1 17:00 | 585 min | Earlier local date |
| LAX → JFK | Mar 11 2028 23:40 | Mar 12 09:00 | 320 min | Domestic red-eye across spring DST |
| JFK → LHR | Dec 31 2027 20:30 | Jan 1 2028 08:10 | 400 min | Year change |
| LHR → CDG | Feb 28 2028 22:55 | Feb 29 00:55 | 60 min | Leap day, midnight |
| SFO → SIN | Feb 28 2028 22:40 | Mar 1 07:50 | 1,030 min | Two-date jump across leap day |
| LAX → HNL | Nov 5 2028 01:30 PDT | Nov 5 04:20 | 350 min | First 01:30 during fall DST change |
| HNL → AKL | Nov 5 2028 22:00 | Nov 7 06:20 | 560 min | Two-date jump across date line |
| ICN → SGN | May 30 2028 19:20 | May 30 22:50 | 330 min | East Asia to Southeast Asia |

The first, second and third groups of three legs run with browser zones Asia/Kathmandu, Pacific/Auckland and America/New_York at widths 360, 800 and 1360 respectively. The trip zone is Asia/Tokyo. Flight-only search deliberately includes outside-trip dates. The test checks local time and date values, booking code, flight number, airline, cabin, seat and page width after import and reload. A separate Honolulu-browser check uses an Asia/Singapore trip and a 390-pixel viewport.

## Confirmed defects and verification

| Priority | Reproduction and root cause | Fix | Evidence |
| --- | --- | --- | --- |
| P1 | Feb 29 between SFO takeoff on Feb 28 and SIN landing on Mar 1 showed an empty day. Structured segments emitted events on their endpoint dates only. | Show an in-transit route on intervening calendar dates, without assigning a full day of travel. Mar 2 and 3 remain free during the Singapore stopover. Regression `5a7eb69`, fix `00fc711`. | [Before](flight-day-before.png) · [After](flight-day-after.png) |
| P1 | Japan Airlines JL402 appeared under United Airlines on the return day. The daily list reused the first airline's automatically generated booking title. | Use the matching flight leg for generated titles, preserving custom names. | [Before](return-day-before.png) · [After](return-day-after.png) |
| P2 | Osaka hotel checkout at 08:45 appeared below the 16:40 departure because the booking list followed insertion order. | Sort bookings by first local event, preserving leg sequence within each flight booking. The 09:30 arrival in San Francisco remains after the 16:40 takeoff in Osaka. Regression `1af9b9f`, fix `dfb05d3`. | [Before](return-day-before.png) · [After](return-day-after.png) |
| P2 | At 360 × 900, open Import from Gmail and choose Flights. Connect Gmail extended to y=901 while fixed navigation started at y=855. | Scroll the newly opened form into view with clearance for the fixed navigation and safe area. The test checks the button bounds and hit target before clicking. Regression `410bc7d`, fix `b03fb65`. | [Before](mobile-connect-before.png) · [After](mobile-connect-after.png) |

The sort is a local-time display heuristic. The app cannot infer absolute chronology across unrelated airports from local wall times. An in-transit row does not reserve schedule time. The page still warns users to check conflicts with structured flights.

## Scenario 2 and limits

- The owner corrects the outbound date and arrival time before importing, confirms zero saved reservations before approval, and refreshes from Gmail after saving. The date and time corrections survived the refresh.
- The eight daily screens cover LAX → NRT, Tokyo arrival Feb 25 at 14:15, check-in at 14:30, four Tokyo nights, Feb 29 checkout and rail transfer, two Osaka nights, then Mar 2 checkout and KIX → SFO. Both hotels' check-in and checkout dates and night counts are verified after reload. The rail transfer uses the existing Other reservation type.
- The owner opens the same saved itinerary from London and Honolulu. Traveler B accepts a viewer invitation from Honolulu and sees the same trip calendar dates, while the owner’s private reservations remain hidden by design.
- Another case imports a three-leg itinerary through JFK and LHR with a multi-day stopover. Dates without travel remain empty and landing links open the correct reservation.
- On a codeshare fixture the listed airline and flight number survive. Two synthetic passenger tickets for the same flight and confirmation produce one leg. Separate booking codes remain separate and a cancelled confirmation is excluded. Waypoint stores one seat per leg and omits the synthetic passenger names and ticket numbers. A separate operator and marketing number cannot be verified as one flight with the current single-airline schema.
- An undated route can be saved without inventing a schedule. The structured segment schema lacks separate fields for an airport display name, operator, passenger, ticket number, terminal, gate, baggage, price, currency, status, notes and attachments.
- Manual booking and Gmail search do not offer an airport picker. The airport search test exercises the Flights search box with 15 entries including LAX, lowercase and full airport names, Tokyo HND/NRT, New York/NYC, San Fran, Ho Chi Minh City/SGN, a misspelling and malformed codes. ArrowDown, Enter, clearing and editing exercise the actual text search. The mock returns no matches. This checks query construction. It cannot establish search relevance or airport validation.
