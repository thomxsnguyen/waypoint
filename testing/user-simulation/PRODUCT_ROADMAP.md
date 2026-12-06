# Product improvement roadmap

| Priority | Area and user problem | Evidence | Proposed change and complexity | User benefit and acceptance criteria |
| --- | --- | --- | --- | --- |
| P0 | Data integrity during competing approvals | Stale approval is covered by the existing optimization regression. | Retain stale-write checks and make the two-tab approval regression part of routine validation. Low. | Competing proposals produce one committed schedule and clear feedback to the other tab. Saved notes survive reload. |
| P1 | F04/F09. A development Maps authentication failure can obscure the itinerary | QA-01 screenshot | Isolate the Maps development failure and add coverage with an actual rejected browser key. Medium. | The list stays interactive and Retry map remains available after the provider rejects a key. |
| P1 | F03/F06. The fixture cannot validate destination relevance or meaningful large routes | A San Diego search returned two Tokyo places. | Expand the deterministic dataset with city-aware results, distinct coordinates and realistic timing constraints. Medium. | The San Diego persona saves at least five local stops and the group persona compares a 15-stop route. |
| P2 | F03/F05. Scheduling a newly saved stop requires a tab change and reselection | MCP journey opened Itinerary after saving places. | Add an optional Schedule action to each saved place. Medium. | One action opens the existing day form with the correct place selected. |
| P2 | F06/F11. Optimization has many controls in a narrow viewport | Mobile comparison and visiting-window screenshots | Consolidate optional settings in the current dialog. Low. | The default route can be previewed immediately and saved constraints remain discoverable with keyboard or touch. |
| P3 | F03/F10. A destination can mean a search area or an individual place | Organizer additional destinations and Discover saved places | Use distinct labels for search areas and saved stops. Low. | A traveler can identify where to add a city and where to schedule a venue. |

No feature removal is justified by this simulation.

For QA-02 and QA-03, consolidate stale and network-error messaging in the optimization dialog (P2, low complexity). Show the next available action once. A disconnected preview should offer retry, and a rejected competing approval should offer regeneration.
