# Waypoint feature coverage

Discovery baseline `b2af20a`. The matrix was opened before regression testing, after the unauthenticated [blind walk](qa-evidence/blind/actions.txt). Count a row as a testable goal or surface, grouping related state transitions and repeated controls. Component templates, API endpoints, requested scenarios and absent capabilities are indexed separately. A pass means the stated local checks passed. It does not certify a live service.

- [Planner, generation and assistants](qa-evidence/inventory-ai.md)
- [Itinerary, places, maps, legacy links and print](qa-evidence/inventory-itinerary.md)
- [Bookings, imports and organizer](qa-evidence/inventory-bookings.md)
- [Routes, controls and API inventory](qa-evidence/controls.md)

## Entry, trips and recovery

| ID | Entry and traveler goal | Expected scenario | Playwright suite | Result and evidence |
|---|---|---|---|---|
|W01|Home via wordmark, sample link, My trips, Start planning|Move between public and guest pages, back and forward|workspace|Pending|
|W02|Main gallery|Photo, caption and alt text change together, reduced motion holds|workspace|Pending|
|W03|Kyoto sample order, later departure, list and numbered map|Compare walks, shift times and select stops by keyboard and click|workspace|Pending|
|W04|Guest login, signup and Google option|See health, account entry and recover from dismissing Clerk|guest|Partial · blind/16.png|
|W05|Clerk verification, invalid credentials, recovery, OAuth and account settings|Complete real identity and recovery round trips|guest|Blocked · no dedicated external account|
|W06|Stored trips, login, logout, return|Switch synthetic accounts and reload, restore saved trips|workspace, journey|Pending|
|W07|Session unavailable or expired|Refresh credentials, preserve saved data|workspace, guest|Pending|
|W08|Privacy and terms|Read disclosures, follow internal back links, verify external targets|workspace|Pending|
|W09|Dashboard empty, draft and new trip links|First trip CTA opens planner, show planned progress|workspace, journey|Pending|
|W10|Dashboard Find a trip|Search name and destination, blank, no match, clear, debounce|workspace|Pending|
|W11|Travel dates menu|All, Draft, Upcoming, In progress and Past produce matching cards|workspace|Pending|
|W12|Previous and Next|Browse >50 saved trips and return to first page|performance|Pending|
|W13|Trip cards, cover photo and fallback|Photo provider success or absence, destination info still usable|workspace|Pending|
|W14|Overview and sidebar|Dates, local time, day links, itinerary, discover, toggle and all trips|workspace, journey|Pending|
|W15|Edit trip|Cancel, Escape, empty fields, long names, emoji, dates, description, time zone and save|workspace, failures|Pending|
|W16|Delete trip|Keep or confirm removal, preserve other trips|workspace, journey|Pending|
|W17|Stale trip edit|Conflicting edits from two tabs preserve first commit|workspace|Pending|
|W18|Recovery|Retry after outage, slow request, offline and online transitions|workspace|Pending|
|W19|Account isolation|Other traveler cannot open private trip with deep link|journey|Pending|
|W20|Legacy Jobs bookmark|Return to overview without obsolete link|background-jobs|Pending|
|W21|Mobile planning|Touch-only journey from home to saved itinerary and revisit|complete-journeys|Pending|
|W22|Keyboard and accessibility|Focus, labels, contrast, motion, zoom and narrow layout|accessibility|Pending|
|W23|Large and slow clients|Open many trips, render large itinerary, recheck after slowdown|performance|Pending|

## Explicit product gaps

The following requested controls are NOT IMPLEMENTED and excluded from pass totals. Archive, duplicate trip, selectable sort, invitations, collaborator roles, read-only sharing, permission revocation, public shared links, notification center, account-wide preference settings, calendar synchronization, live weather and dark mode. A saved place is the nearest equivalent to a favorite. Other gaps appear alongside the corresponding workflow in the linked matrices.
