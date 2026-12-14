# Daily planning and places

Inventory taken after the blind session at b2af20a. Table entries group controls by traveler task. Test names refer to frontend/tests, with QA referring to itinerary-qa.spec.ts. Existing specs include journey.spec.ts (J), failures.spec.ts (F), san-diego.spec.ts (S) and trip-chat.spec.ts (T). New tests use the Go E2E service with isolated PostgreSQL. Places and maps are synthetic. Day assistant responses are synthetic, with real writes to the test API unless otherwise noted.

| ID | Entry and goal | Controls and expected scenario | Test evidence | Actual | Status |
|---|---|---|---|---|---|
| I01 | Explore and Saved places in global navigation | Select a trip, open the requested panel, return to My trips. Empty selector offers Start planning, previous and next appear per 50 trips, loading or retry on failure | QA discovery | Pending | Pending |
| I02 | Legacy trip places URL | Redirect to Trip planner discovery section | QA discovery | Pending | Pending |
| I03 | Trip planner search | At least two characters trigger debounced results and busy indicator. Replace the query quickly, close and reopen results or use Escape | QA discovery, S | Pending | Pending |
| I04 | Search destination selector | An additional organizer destination changes where the search looks | QA discovery | Pending | Pending |
| I05 | Filters menu | Minimum rating, review count, applied count, no matches, reset, Escape and outside dismissal | S, QA discovery | Pending | Pending |
| I06 | Result details | Toggle View more and View less, address, Google rating and attribution, review count, Google Maps, Yelp and query links | J, S | Pending | Pending |
| I07 | Result photos | Lazy image, credit link, failed photos fall back to a symbol | S, QA discovery | Pending | Pending |
| I08 | Search recovery | Empty results, outage and re-entry of a valid query preserve the itinerary | F | Pending | Pending |
| I09 | Save a result | Save to trip, busy and saved states, disallow a second save, enable Add to itinerary | J, S | Pending | Pending |
| I10 | Saved places panel | Empty and loading, close panel, Edit notes, save, reload and edit when details are offline | QA discovery, F | Pending | Pending |
| I11 | Schedule a saved place | Results and collection open a scheduling dialog with day and linked place, defaults and optional fields. Confirm, see the selected day and saved activity | J, S | Pending | Pending |
| I12 | Remove saved place | Cancel, then confirm removal and cascade only its linked activities | J, F | Pending | Pending |
| I13 | Timeline and day menu | Loading and empty messages, Discover places jump link, sidebar, day buttons and selected day after refresh | J, F, QA activity | Pending | Pending |
| I14 | Add activity | Custom name or untitled, optional linked place, start time, 1–1440 minutes, default hour, notes, submit twice, validation and cancel | J, QA activity | Pending | Pending |
| I15 | Edit activity and move days | Rename, local time, overnight warning, duration, notes, move to another day, saved indication, reopen | J, QA activity | Pending | Pending |
| I16 | Reorder activities | Up and down boundaries and dragging onto another item update the order on reload | J, QA activity | Pending | Pending |
| I17 | Remove an activity | Remove directly, verify after refresh and leave the saved place intact | QA activity | Pending | Pending |
| I18 | Editing collision | Two tabs editing the same activity must not overwrite a newer change | QA concurrency | Pending | Pending |
| I19 | Map visibility and unavailable states | Hide and show map, no coordinates, loading, failed script or authentication and Retry map, schedule stays usable | J, F, QA map | Pending | Pending |
| I20 | Select stops | Map count, numbering, bounds, timeline title and map buttons update selection in both directions after reorder | J, QA map | Pending | Pending |
| I21 | Start destination | At least two mapped stops, arrows and leg times, hide route, unavailable routes show labeled approximations, no provider calls on a lone pin | J, QA map | Pending | Pending |
| I22 | Export itinerary | Loading and retry, empty and populated days, notes and trip time zone, browser Print or save PDF action | QA export | Pending | Pending |
| I23 | Ask Waypoint on a day | Open, focus, quick prompts, show schedule, reply, follow up, busy state, Escape, reopen, API failure and retry | QA assistant | Pending | Pending |
| I24 | Adjust a visit with the assistant | Inspect proposed start and duration, Apply change or confirm by text, undo and redo timing. Verify the persisted activity | QA assistant | Pending | Pending |
| I25 | Stale proposal | Edit the same stop after a preview, reject the expired proposal without data loss | QA assistant | Pending | Pending |
| I26 | Generate or replace a day | Show window, places, estimates and replacements, save and reload. Confirm an addition separately | T, QA assistant | Pending | Pending |
| I27 | Address autocomplete | Search for independent addresses as distinct from place search | discover-places.tsx | Place query only | NOT IMPLEMENTED |
| I28 | Travel mode selection | Switch between walking, transit, cycling and driving | day-route.tsx | Only driving is exposed on the map | NOT IMPLEMENTED |
| I29 | Optimize an actual trip via the UI | Automatically reorder stops and apply or reject route changes | itinerary/page.tsx, route-preview.tsx | Route preview component has no active entry point. The landing sample is separate | NOT IMPLEMENTED |
| I30 | Fixed appointment locks and reservation protection | Use flight, hotel or restaurant times to protect stops during regeneration or optimization | activity-form.tsx, trip-assistant.tsx | No lock or reservation binding in the UI | NOT IMPLEMENTED |
| I31 | Conflict prevention in manual schedule | Warn of overlapping activities, block duplicate activities, edit end time separately | activity-form.tsx | Manual entries use start and duration, individual times may overlap | NOT IMPLEMENTED |
| I32 | Schedule simulation | Experiment with itinerary changes before applying | day-scenario.tsx | Component has no active entry point | NOT IMPLEMENTED |
| I33 | Native browser print, live Google Maps and Routes | Complete external print dialog and compare real traffic durations | External tools | Providers and native print are outside the isolated browser suite | BLOCKED |
