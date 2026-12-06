# Executive summary

Two browser tabs applied competing proposals after a traveler edited an appointment. One tab saved, the other rejected its stale preview, and the edited note survived reload. The losing tab repeated its recovery instruction.

Seven simulated personas ran **79 browser steps. 78 passed and one was blocked**. Separately, all four existing end-to-end regressions passed in 12.6 seconds. The completion rate describes scripted checks. Geographic trip planning remains partly unverified.

| Workflow | Observed outcome |
| --- | --- |
| Search → map → itinerary | Saved two fixture venues, scheduled visits, selected a marker and verified list/marker synchronization. The map is attached to scheduled visits. |
| Edit → optimize → approve | The two-tab run edited an appointment before generating proposals. Approval persisted new times and the edited note. |
| Create → save → session recovery | The returning persona selected a saved trip from the dashboard in an isolated session and recovered both visits after refresh. |
| Modify appointment → recalculate | A revised start time could be replanned. Selecting a fixed appointment kept 09:30 even when the alternative would have reduced travel. |
| Remove destination → map | The spontaneous traveler removed a scheduled venue. Exactly one marker and one visit remained. |
| Provider failure → retry | Controlled search and map failures recovered. An interrupted route preview retried successfully. A separate unmocked development Maps-key error obscured the app. |
| Concurrent edits → stale rejection | The supplemental regression rejected approval after an independent edit. The two-tab race also protected the saved schedule. |
| Select trip → restore itinerary | The returning persona reopened the tourist’s saved trip and later found a renamed trip on the dashboard. |

With fixture routing, a two-stop walk fell from 10 to 3 estimated minutes (70%). A fixed appointment kept both estimates at 10 minutes. A 30-minute visit in a 20-minute window produced a conflict and disabled approval. Each comparison holds its inputs constant. [Routing samples](benchmarks/routing.json)

The group planner saved 15 organizer destinations and approved a day containing 15 visits to two fixture venues. The first-time traveler searched for five San Diego landmarks and received the same two Tokyo fixtures each time. Live geographic relevance, production authentication, live map gestures, screen-reader use, and physical-device touch remain unverified. At 320px the itinerary fit horizontally, but eight of 27 controls had a dimension below 24px.

Prioritize city-aware test fixtures and the Maps failure flow before relying on this audit for production. The immediate copy fixes are the repeated stale-preview instruction and the “Failed to fetch” message. [Findings](BUG_REPORT.md) · [Acceptance criteria](PRODUCT_ROADMAP.md)
