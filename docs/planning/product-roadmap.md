# Waypoint product roadmap

Use the [project scope](project-scope.md) and [MVP implementation plan](mvp-implementation-plan.md) for release boundaries. Coordinate shared edits with the [collaboration plan](trip-collaboration-plan.md) and verify changes against the [test plan](test-plan.md).

## P0 · Protect saved trips

- Test competing approvals in two tabs. Exactly one change should commit, saved notes should survive a reload, and the other tab should offer a fresh preview.
- Recheck ownership, itinerary revisions, reservations and transfer windows before applying changes. Reject a whole proposal if one step is stale.

## P1 · Improve itinerary changes and recommendations

- Add approved delete and restore, bulk time shifts and cross-day moves. Show all affected stops in one review and support undo. Measure the saved outcome of each request.
- Expand city-specific place fixtures with distinct coordinates, opening windows, prices, accessibility and transit constraints. Test five local stops in San Diego and a 15-stop group route.
- Search nearby neighborhoods before repeating a venue. Explain when coverage is exhausted or a price, menu or opening time is unverified.
- Keep the itinerary usable when the map provider rejects a credential. Make retry available without losing edits.

## P2 · Reduce planning friction

- Open the day form directly from a saved place with that place selected.
- Keep optional routing and visiting-window settings accessible by keyboard and touch on narrow screens. Offer one clear retry or regeneration action when a preview fails.
- Measure model loading, classification, place search and validation separately. Set an overall deadline for requests with multiple model calls.
- Test long conversations, unseen multilingual requests, trip switching and corrected preferences. Track false confirmations and unnecessary questions. Retire the legacy raw approval path once older clients migrate.

## P3 · Clarify destinations and alternatives

- Distinguish search areas from saved stops so travelers know where to add a city and where to schedule a visit.
- Evaluate saving named alternative schedules separately from applying changes to the active itinerary.
