# Can Waypoint plan a vacation for an impatient first-time traveler?

**A traveler with a destination can now get to a reviewable plan with little typing. A traveler who wants Waypoint to choose the destination or protect existing bookings still has to do substantial planning.** Four answers produced a correct solo Tokyo brief after the fixes. A week off and a $1,500 budget produced another request for a city.

This was simulated use by an automated browser, with no human study participants. **Observed** below means a screen, response or saved record was inspected. **Risk** and **recommendation** express a usability judgment. The recorded times cover automation and waiting. They exclude the time a human would take to read, decide and type. No human completion time or abandonment rate was measured.

## What happened on the first visit

The [blind session](qa-evidence/blind/actions.txt) started at the local home page, before source inspection. The traveler used visible controls and asked for a five-day Tokyo vacation. No account credentials or test shortcuts were used during this session.

| Action in order | Observed result | Recorded automation time |
|---|---|---:|
| Select Start planning | The first question appeared with a text field and Plan near me | 2.327 s |
| Send the Tokyo request | Waypoint asked for the origin and retained the five-day duration | 3.315 s |
| Answer “LA” | The origin question was still on screen | 22.015 s |
| Re-enter “Los Angeles” | The start-date question appeared | 1.822 s |
| Enter “April 10, 2027” | The next question asked for party size | 1.817 s |
| Enter “1” | The planner still asked who was coming | 2.816 s |
| Try “just me”, “Solo” and “I am traveling alone” | The same companion prompt remained after all three submissions | 1.818, 1.824 and 1.832 s |

**One Start planning click and eight submitted answers consumed 39.586 seconds of recorded action time without reaching review.** This sum excludes passive snapshots. A reply helper handled the first two submissions, so their exact mouse-click count is unknown. The 22-second interval includes the automation waiting for a changed prompt. It cannot be attributed entirely to the server. Four answers left the same question visible. One required spelling out a city, and the other three gave no way forward.

The traveler then clicked My trips, Ask Waypoint and Send, asking it to do everything. The assistant directed the traveler to the page already open. Closing chat and clicking Sign in brought up [Clerk](qa-evidence/blind/17.png). That was five more button or link activations and one more typed message. The three distinct pages were home, questions and guest My trips. The traveler left the planner, tried another entry point and reached an account prompt without a saved itinerary. The highest abandonment risk was the third failed attempt to say “solo”. Repeating the prompt gave no clue that a different answer might help.

## What changed and how much effort remained

**Local model.** In the [isolated solo replay](qa-evidence/intake-after/solo.json), the same Tokyo request, “LA”, “April 10, 2027” and “1” reached review. The summary had Los Angeles, Tokyo, April 10–14, one solo traveler and Japan time. No question repeated. The four observed responses took 5.413, 2.810, 2.682 and 3.715 seconds, totaling 14.620 seconds. The busy indicator appeared in 5–109 ms. The [earlier four-message replay](qa-evidence/intake-before/solo.json) had three repeats. This verifies intake through review. The local-model replay stopped there.

**Saved trip.** The [Chromium journeys](frontend/tests/complete-journeys.spec.ts) used scripted intake, a synthetic session and fixed model and place responses. The browser exercised the local Go scheduling code and isolated PostgreSQL writes. It checked the last day, returned to My trips, reopened the trip and checked all five days. Each day contained two distinct places. The fixture only supplies two Tokyo venues, so ten activities do not establish a varied five-day vacation.

| First visible saved itinerary | Manual inputs | Clicks or taps | Elapsed from opening home | After test sign-in |
|---|---:|---:|---:|---:|
| Desktop, 1366 × 768 | 4 answers | 7 clicks | 6.189 s | 1.381 s |
| Touch, 390 × 844 | 4 answers | 11 taps | 6.343 s | 1.518 s |

Each row is one observation from the `generation` attachment in [journeys-before](qa-evidence/runs/journeys-before/html/index.html). The seven activations were Start planning, four sends, Plan My Trip and one test sign-in. On mobile the script also tapped the input four times. Text was filled programmatically. Real sign-in effort, a phone keyboard and live provider delays were outside the measurement. The user crossed four pages through the first itinerary, counting review as part of the question page and sign-in as a state of generation. Checking day five and reopening added four activations across the itinerary, dashboard and trip overview.

In the [final rerun](qa-evidence/final.json), all 15 journey executions across three engines passed. The two Chromium observations from home to first itinerary were 3.085 s on desktop and 4.126 s on touch. Machine load and a warm development server varied across runs, so the difference from the earlier measurements cannot be attributed to the fixes.

The initial five journey tests produced four passes and one failure. Reloading during day two resumed generation. Losing the response *after* trip creation and selecting Try again created two trips, one empty. That makes a retry look like a second vacation. The revised creation flow reuses the draft’s request ID. The regression check requires exactly one saved trip. The first-run failure is recorded separately from any later regression result.

## Nine traveler scenarios

| Scenario | Observed outcome | Risk or missing evidence |
|---|---|---|
| A · Plan Tokyo for me | The first visit stalled on companions. The local replay reached review in four answers. The controlled journey saved and reopened five days. | A full trip from a live model with varied venues, sensible travel times and current opening hours remains unverified. |
| B · A week and $1,500 | The [21-turn local conversation](qa-evidence/intake-after/undecided.json) kept the week and budget preference. It changed Japan to Korea and later recorded five travelers. Eighteen turns left the visible question unchanged. The 21 submissions totaled 134.914 seconds of response time. | The traveler never supplied an origin. Some repeated prompts still saved other facts, but the screen gave little sign of progress. “Somewhere cheap” produced no destination shortlist. |
| C · Six friends in Las Vegas | One [local prompt](qa-evidence/intake-after/group.json) captured Las Vegas, four days, six people and Friends in 1.690 s. Separately, a prepared trip held a shared suite, minivan, tour, restaurant, bus and flight in date order after reload. In a separate spend test, $600.30 against $600 showed a $0.30 overage. | Changing traveler count in intake does not establish a recalculated group budget. Shared costs, individual balances and settlement are unavailable. |
| D · Existing bookings | A test hotel and flight remained intact after an approved timing change. A manually scheduled dinner at 18:00 survived a separate replacement test. | A dinner name containing “7 PM” creates no fixed appointment. No reservation lock or user-facing trip optimizer was available to verify protection. |
| E · Repeated changes | Activities moved between days, reordered by drag and arrow controls, and survived reload. Timing undo and redo worked. Removing a linked saved place required confirmation. Reducing a budget exposed the overage. | A stay cannot be edited in place. A traveler must switch screens to record changes. Driving is the only mapped mode. Undo does not cover every action. |
| F · Leave tomorrow | A single scripted request for tomorrow created one day. Closing the tab, signing back in and reopening showed the saved schedule. | Tomorrow came from the browser date. The fixture does not establish real-time availability, suitability for late arrivals or live advice about past dates. |
| G · Return later | Synthetic travelers reopened stored trips. Conflicting edits were rejected and another account could not open a private itinerary. A day-two generation refresh resumed the remaining work. | A draft held in the current tab and a saved trip have different recovery guarantees. Cross-device draft recovery and real session renewal were not established. |
| H · International travel | A Dec 31–Jan 2 stay showed two nights in Japan time. Japanese reservation labels persisted. A 23:45 activity with a 30-minute duration stayed on its original day with a warning. | Manual overnight flight legs, independent arrival zones and currency conversion are unsupported. Switching a search destination required an existing additional destination supplied by the test API. |
| I · Mobile only | The touch journey reached day five and reopened the trip without hover or desktop controls. | A simulated viewport does not establish behavior under a physical keyboard overlay, poor cellular coverage or device-specific touch gestures. |

## Screen-by-screen review

The following observations combine the [route inventory](qa-evidence/controls.md), [planner checks](qa-evidence/inventory-ai.md), [itinerary checks](qa-evidence/inventory-itinerary.md) and [organizer checks](qa-evidence/inventory-bookings.md). The right column contains proposed improvements.

| Screen or state | Observed behavior | Risk and recommended change |
|---|---|---|
| Home and Kyoto sample | Start planning leads directly to a question. The sample lets a traveler compare two walking orders, shift departure and select numbered stops. | The word “optimize” suggests the same choice will appear in a saved trip. Identify the comparison as a sample and describe actual trip controls accurately. |
| Questions and location | A single question uses a shared reply box. Destination suggestions can be accepted or bypassed. Denying location preserved a typed city in the recovery check. | When the prompt repeats, show what was understood and one example of the missing answer. Keep manual entry available without another permission prompt. |
| Review and preferences | The traveler can revise the brief and expand optional preferences before Plan My Trip. | Surface any recognized cost or mobility constraint beside the dates. Clarify whether a budget is only a preference or a spending limit. |
| Guest My trips, help and authentication | Help directed the guest back to My trips. The [development dialogs](qa-evidence/guest/guest.txt) offered email and Google. | Offer a direct sign-in action with a return to the draft. Live registration, OAuth, recovery and account settings were not completed. |
| Trip generation and recovery | Progress identifies the current day. Errors offer retry and a path to the planner or partially saved trip. | Tell travelers how many days are already safe and whether retry resumes them. Make the recovery action specific, such as “Finish remaining days”. |
| My trips and dashboard chat | Search, date filters and progress help distinguish trips. New trip opens the question flow. Dashboard chat can preview plans or target a saved trip. | Make the active trip unmistakable in chat. Offer Continue on an unfinished trip to avoid a second trip selection. |
| Overview, sidebar and trip dialogs | The overview summarizes dates and local time. The sidebar can hide, exposes trip sections and offers edit and deletion. Destructive trip deletion requires confirmation. | Keep the current trip and day visible even with the sidebar closed. Keep permanent deletion behind confirmation. |
| Explore and Saved places | Both header entries ask the traveler to choose a trip. Search supports a rating and review filter. A result needs Save to trip, Add to itinerary and Add activity to appear on the day. | Reuse the current trip and selected day. Offer a single Add to today action with optional details. A saved place alone may be mistaken for a scheduled visit. |
| Daily itinerary and activity dialog | An empty form creates an untitled one-hour activity. Editing can move it to another day while the original day stays selected. Direct removal takes one click. | Link to the destination day after a move. Offer short-lived Undo on removal and explain the default duration before saving. |
| Map and route | Start destination appears with two mapped stops. The controlled route drew an arrow and time. Missing coordinates left the activity in the list. Failed routing displayed an approximation. | “Show driving times” better describes the action. Explain when a stop is missing location data. Actual traffic and navigation were not evaluated. |
| Day assistant | Schedule, café suggestions, proposed replacements, explicit approval and timing undo are available. Stale edits now trigger a refresh. | Show a brief summary of affected stops with a visible Cancel action. Avoid relying on users to infer that a different question discards a pending suggestion. |
| Organizer, spending and ideas | Budget and expense forms track USD totals. The reservation list switches by trip. Activity ideas can be requested when enabled. | Recording lodging and its expense requires separate entries. Offer optional expense creation with the amount visible for review. Label estimates distinctly from confirmed prices. |
| Booking import and review | Organizer’s Gmail shortcut leads to the overview, where the traveler selects Import from Gmail again before connecting. The mock search paged beyond 30 messages. Six matching host replies merged into one candidate. | Open review from the first shortcut. Keep explicit selection before saving. Show unmatched and pending dates clearly. Synthetic messages cannot estimate real inbox coverage. |
| Booking details | The page shows provider, dates, nights, guests, address and reference when available. It supports code copying, provider and map links, Gmail refresh and a return to reservations. | Show an obvious correction path for wrong imported data. Provider and map link targets were inspected without following them or changing any real reservation. |
| Itinerary export | Printing stayed disabled during a failed load. Retry restored the local time zone, notes and empty days. One click invoked the print stub once. | Explain that the browser handles PDF saving. No native print or PDF output was verified. |
| Older Places and Jobs links | Places redirects to discovery. Jobs returns to the overview. | Returning users may search for a missing background-planning panel. Offer a short explanation if old bookmarks remain common. |
| Terms and Privacy | Terms links to Privacy and Google terms. Privacy links to Clerk and offers navigation back to the workspace. | Put the relevant privacy explanation alongside location and Gmail access requests so the traveler can decide without losing progress. |

## Recovery and trust

The [original day-assistant run](qa-evidence/intake-before/day.json) returned nine errors across 16 requests. Several unrelated prompts suggested the same museum replacement. No proposal was saved without approval. In the [targeted replay](qa-evidence/intake-after/day.json), four unsupported requests received guidance without a pending action. An explicit request to move the first stop from 09:00 to 11:30 required approval. The [reopened schedule](qa-evidence/intake-after/day-reload.png) showed the new time. This narrow replay does not establish recovery for every earlier model error.

Three protections particularly matter to an impatient user. A second draft now survives the completion of an earlier save. A proposed time change cannot silently alter a stop moved to another day in a second tab. Invalid calendar dates no longer roll into the next month during the tested imports. These fixes reduce avoidable re-entry and incorrect plans.

The initial Chromium layout sweep checked eight screens or states at nine viewport sizes from 320 × 568 to 1920 × 1080. Its 72 records had no horizontal overflow or flagged controls. Axe recorded no violations on those snapshots, with checks still requiring review for contrast, label matching and ARIA use. The keyboard test exposed lost focus after closing Edit trip. The targeted rerun restored focus in Chromium, Firefox and WebKit. These checks do not substitute for assistive technology testing. See the [accessibility tests](frontend/tests/accessibility.spec.ts) and local reports `a11y-before` and `a11y-fix`.

## What to simplify first

1. **Help an undecided traveler choose.** After a second vague answer, ask one useful constraint or show a few plausible destinations with assumptions. Acknowledge facts already captured.
2. **Protect commitments.** Let the traveler mark dates and times as fixed and show conflicts before suggesting a replacement. Keep confirmation for destructive changes and booking imports.
3. **Remove repeat navigation.** Open Gmail review directly from Organizer, carry the current trip into Explore and offer a direct way to add a place to the selected day.
4. **Make recovery explicit.** Show the last saved day, where a moved visit went and how to undo a mistaken removal. The traveler should never have to guess whether clicking again will duplicate a trip.

## Phone layout and accessibility follow-up

Looking at the 320 × 568 screenshots revealed two issues outside the initial horizontal-overflow check. The selected day label extended beyond its colored button in a scrollable row. The floating chat launcher also covered the right side of content above the bottom bar. See [before](qa-evidence/baseline/mobile-before.png) and [after](qa-evidence/baseline/mobile-after.png). The small black N in those two development captures is a framework control. The test configuration now hides it to keep the Home target clear. See final [day navigation](qa-evidence/baseline/navigation-final.png), [trip overview](qa-evidence/baseline/overview-final.png) and [organizer](qa-evidence/baseline/organizer-final.png). On a phone the launcher reads “Ask” and retains the accessible name “Ask Waypoint”. Later days still require horizontal navigation.

The [final layout results](qa-evidence/final.json) cover eight screens or overlays at 320 × 568, 375 × 667, 390 × 844, 430 × 932, 768 × 1024, 1024 × 768, 1366 × 768, 1440 × 900 and 1920 × 1080 in three engines. The 216 samples tested document width and selected control bounds. The day buttons and bottom bar also have a dedicated geometry and interaction check at all four phone widths. These checks cannot prove there is no overlap anywhere under arbitrary content. Keyboard traversal and Escape were tested at 640 × 400 as a proxy for 200% reflow. Native browser zoom, a physical keyboard overlay and screen-reader use are unverified.

## Traveler assessment

**75/100.** This is a judgment against the traveler's goal under the tested conditions, not a conversion rate or a forecast of user satisfaction. The weights come from the test brief. A missing capability can limit trip usefulness without counting as a failed test of an existing feature.

| Area | Score | Evidence for each deduction |
|---|---:|---|
| Core functionality | 21/25 | −4 because recording a flight or dinner does not reserve that time on a daily schedule. Scenario D needed a separate manual activity. |
| Ease of use | 14/20 | −4 for 18 unchanged headings in 21 answers with little feedback about stored details. −2 for the Organizer → Overview → Import from Gmail detour. |
| AI planning effectiveness | 7/15 | −3 for unobserved cost and mobility enforcement in the $1,500 and walking checks. −3 for inappropriate replacement previews in the original day chat, with only five narrow paths verified after fixes. −2 for offering no destinations in response to “somewhere cheap”. |
| Performance | 11/15 | −2 for the 4.804 s median slow-link LCP. −2 for the 5.311 s median answer wait even among successful local model requests. [Measurements](PERFORMANCE_REPORT.md). |
| Reliability and recovery | 8/10 | −2 for two roughly 20 s intake failures under live inference. The draft was recoverable, but completing it required retry. [AI6](BUG_REPORT.md). |
| Mobile | 9/10 | −1 because only the first two day buttons fit fully at 320 px and no explicit next-day cue points to the remaining days. The touch journey still reached day five. |
| Accessibility | 5/5 | No deduction for the checks run. Dialog and assistant focus returned and axe identified no violations across 24 sampled states. Contrast, ARIA and label checks included inconclusive results requiring manual review. This is not a certification. |
| **Total** | **75/100** | A known destination and a willingness to review the result remain important. |

**Decision.** Someone with minimal information can create and revisit a structured trip in the controlled tests. They cannot yet rely on Waypoint alone for an affordable, realistic schedule built around bookings. The fastest way to improve the experience is to recognize undecided travelers early and make existing commitments visible during day planning.
