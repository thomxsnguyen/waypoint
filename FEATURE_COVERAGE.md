# Waypoint feature coverage

Discovery baseline `b2af20a`. The matrix was opened before regression testing, after the unauthenticated [blind walk](qa-evidence/blind/actions.txt). Count a row as a testable goal or surface, grouping related state transitions and repeated controls. Component templates, API endpoints, requested scenarios and absent capabilities are indexed separately. A pass means the stated local checks passed. It does not certify a live service.

- [Planner, generation and assistants](qa-evidence/inventory-ai.md)
- [Itinerary, places, maps, legacy links and print](qa-evidence/inventory-itinerary.md)
- [Bookings, imports and organizer](qa-evidence/inventory-bookings.md)
- [Routes, controls and API inventory](qa-evidence/controls.md)

## Counting and evidence

The 15 pages, 294 control and status templates and 31 registered HTTP paths are indexed in the [baseline census](qa-evidence/controls.md). Of 97 inventory entries, AI19 repeats I24–I25 and AI21 repeats O12. These two cross-references are excluded from the counts below. AI18 and AI20 assess live response quality separately from the chat interface in I23 and I26. Each other row counts one workflow, even if it involves multiple controls, retries or browser engines. A dining reservation and a scheduled dinner are different workflows. Provider configuration counts separately when the entry path changes. Related workflows sometimes touch the same screen. Missing capabilities never count as successful tests.

| Workflow group | Present | Tested | Pass | Fail | Partial | Blocked |
|---|---:|---:|---:|---:|---:|---:|
| Entry, trips, accessibility and recovery | 23 | 22 | 21 | 0 | 1 | 1 |
| Planning and assistants | 19 | 19 | 16 | 0 | 3 | 0 |
| Itinerary, discovery, navigation and maps | 27 | 26 | 26 | 0 | 0 | 1 |
| Organizer and bookings | 26 | 25 | 25 | 0 | 0 | 1 |
| **Total** | **95** | **92** | **88** | **0** | **4** | **3** |

Pass covers the specific assertions in each row. Partial means some assertions succeeded while a branch remains unverified or real model behavior was inconsistent. Blocked means the relevant live action could not be exercised. The intermittent model timeout affects partially verified workflows AI18 and AI20. A browser assertion that a 503 preserves a draft cannot establish an available model.

Look up each suite name in [the browser tests](frontend/tests). The [case index](qa-evidence/final.json) includes titles, browsers, outcomes and measurements. The [no-Gmail configuration](qa-evidence/unconfigured.json), [guest dialogs](qa-evidence/guest/guest.txt) and [model conversations](qa-evidence/ai-results.md) are independent checks. See [testing instructions](TESTING.md) for local artifacts, service boundaries and commands.

## Entry, trips and recovery

| ID | Entry and traveler goal | Expected scenario | Playwright suite | Result and evidence |
|---|---|---|---|---|
|W01|Home via wordmark, sample link, My trips, Start planning|Move between public and guest pages, back and forward|workspace|PASS · Sample, My trips, Home, wordmark and Start planning opened the expected pages. Back restored the sample.|
|W02|Main gallery|Photo, caption and alt text change together, reduced motion holds|workspace|PASS · Kyoto changed to Paris. Reduced motion stopped further rotation. Two initial photos loaded.|
|W03|Kyoto sample order, later departure, list and numbered map|Compare walks, shift times and select stops by keyboard and click|workspace|PASS · 25-minute shorter route, delayed first visit at 09:30, keyboard and list selection agreed.|
|W04|Guest login, signup and Google option|See health, account entry and recover from dismissing Clerk|guest.live|PASS · Local API health, Clerk email and Google entry, sign-up and dismiss. [Guest record](qa-evidence/guest/guest.txt).|
|W05|Clerk verification, invalid credentials, recovery, OAuth and account settings|Complete real identity and recovery round trips|guest|BLOCKED · No authorized test identity for real credential submission, recovery, MFA or OAuth.|
|W06|Stored trips, login, logout, return|Switch synthetic accounts and reload, restore saved trips|workspace, journey, complete-journeys|PASS · Two trips survived reload and session switch. A closed tab reopened to the stored itinerary after test login.|
|W07|Session unavailable or expired|Refresh credentials, preserve saved data|workspace|PARTIAL · Injected 401 showed recovery copy and reloaded the trip. Clerk token renewal and expired-session sign-out need credentials.|
|W08|Privacy and terms|Read disclosures, follow internal back links, verify external targets|workspace, guest.live|PASS · Terms linked to Privacy, Google and Clerk targets checked, wordmark returned to trips.|
|W09|Dashboard empty, draft and new trip links|First trip CTA opens planner, show planned progress|workspace, journey|PASS · Both creation links opened the same first question. Empty and partially planned cards differed.|
|W10|Dashboard Find a trip|Search name and destination, blank, no match, clear, debounce|workspace|PASS · Lisbon and the croissant emoji found their trips. An unmatched query showed recovery text. Clearing restored all three.|
|W11|Travel dates menu|All, Draft, Upcoming, In progress and Past produce matching cards|workspace|PASS · Each time status found one seeded trip. Draft and All showed three.|
|W12|Previous and Next|Browse >50 saved trips and return to first page|workspace, performance|PASS · 51 trips yielded pages of 50 and 1. Next disabled on the second page. The initial debounce no longer resets the offset.|
|W13|Trip cards, cover photo and fallback|Photo provider success or absence, destination info still usable|workspace|PASS · Synthetic Wikimedia thumbnail appeared on Tokyo. The other cards retained the fallback.|
|W14|Overview and sidebar|Dates, local time, day links, itinerary, discover, toggle and all trips|workspace, journey|PASS · Japan time, overview day two after refresh, discovery link, sidebar resizing and all-trips link worked.|
|W15|Edit trip|Cancel, Escape, empty fields, long names, emoji, dates, description, time zone and save|workspace, failures|PASS · Blank, reversed dates and invalid zone stayed editable. A 120-character Japanese title and emoji persisted.|
|W16|Delete trip|Keep or confirm removal, preserve other trips|workspace, journey|PASS · Keep canceled removal. Confirming deleted the chosen trip and retained the other one.|
|W17|Stale trip edit|Conflicting edits from two tabs preserve first commit|workspace|PASS · A conflicting title returned a conflict message. A fresh read preserved the earlier edit.|
|W18|Recovery|Retry after outage, slow request, offline and online transitions|workspace|PASS · Held request showed loading. Offline retry failed visibly. Reconnection and retry restored the saved trip.|
|W19|Account isolation|Other traveler cannot open private trip with deep link|journey|PASS · Second traveler received 404. Private trip content stayed hidden.|
|W20|Legacy Jobs bookmark|Return to overview without obsolete link|background-jobs|PASS · Legacy job bookmark redirected to the trip overview.|
|W21|Mobile planning|Touch-only journey from home to saved itinerary and revisit|complete-journeys|PASS · Touch taps at 390 × 844 reached day five and reopened five planned days. See scenario I.|
|W22|Keyboard and accessibility|Focus, labels, contrast, motion, zoom and narrow layout|accessibility, recovery|PASS · Keyboard dialog focus restored, chat dismissal restored the launcher. Layout and axe measurements cover eight states per engine.|
|W23|Large and slow clients|Open many trips, render large itinerary, recheck after slowdown|performance|PASS · 51 saved trips and 120 activities across 30 days loaded. Under throttling an edit persisted. Latency exceeded some targets.|

## Explicit product gaps

The following requested controls are NOT IMPLEMENTED and excluded from pass totals. Archive, duplicate trip, selectable sort, invitations, collaborator roles, read-only sharing, permission revocation, public shared links, notification center, account-wide preference settings, calendar synchronization, live weather and dark mode. A saved place is the nearest equivalent to a favorite. Other gaps appear alongside the corresponding workflow in the linked matrices.
