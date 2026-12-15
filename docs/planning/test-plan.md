# Waypoint test plan

Use synthetic travelers and disposable trips. Check visible outcomes and saved state after reload. Record provider outages separately.

## Feature coverage

| Feature | Scenario | Follow-up |
| --- | --- | --- |
| F01 · Authentication | Verify protected entry, synthetic login/logout and ownership. | Use a disposable Clerk testing instance for signup, invalid password and recovery. |
| F02 · Trip management | Create, reopen, rename and delete trips. Submit invalid dates or blank inputs. | Test finding a past trip in a mixed dashboard with at least 30 records. |
| F03 · Destinations | Search by name, save, edit notes, remove and test geographic relevance. | Supply geographically distinct fixtures and provide a direct scheduling action. |
| F04 · Map | Select a marker, select a list item, retry after failure and remove a linked place. | Preserve list navigation during provider failure and exercise gestures on a real device. |
| F05 · Itinerary | Schedule timed visits, change duration and order, move between days and reload. | Offer scheduling from a saved place and explain the scope of visiting windows. |
| F06 · Optimization | Compare the same stops before and after optimization. Test a fixed time, conflicting window, repeated request and long day. | Keep optional constraints available without crowding the initial preview. |
| F07 · Route simulation | Cancel, apply, race two approvals and try applying a stale proposal. | Show the regeneration instruction once and retain the explicit apply step. |
| F08 · Persistence | Reload saved activities, reopen in a new session and interrupt an unsaved edit. | Consider a dirty-form warning if users frequently lose drafts. |
| F09 · Performance | Measure search, route preview and large-day loading. Interrupt and retry requests. | Exercise separate provider and network outages and improve retry copy. |
| F10 · Navigation | Find creation, discovery, daily planning, comparison and logistics via visible controls. | Add an optional Schedule action to each saved place. |
| F11 · Mobile accessibility | Use 390px and 320px viewports, follow keyboard focus and measure touch controls. | Increase tap areas around the shortest links and retest focus and spacing. |

## Traveler scenarios

| Traveler | Goal |
| --- | --- |
| First-time tourist | Plan a one-day San Diego visit with five to eight stops. |
| Frustrated user | Recover from invalid inputs, interrupted requests and slow search. |
| Group planner | Manage a four-day trip with 15 destinations and a busy day. |
| Mobile traveler | Edit and approve an itinerary on a narrow screen. |
| Returning user | Find a previously saved itinerary and resume planning. |
| Spontaneous traveler | Reorder, reject, regenerate, approve and remove a scheduled stop. |
| Time-constrained traveler | Retain a fixed appointment while optimizing. |

## Pilot checks

1. Check registration, session expiry and reauthentication in staging.
2. Verify Maps and Places key restrictions, geographic relevance, quotas and touch gestures on a physical phone.
3. Test screen-reader navigation and draft cancellation with travelers.
4. Restart the database and rehearse a restore from a disposable staging snapshot.
5. Measure trip discovery and long-route performance with multiple accounts and distinct venues.
