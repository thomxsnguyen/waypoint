# Trip planning

## Trip planner

Open **Trip planner** and type a name in the search bar above your itinerary. Save a result, then choose **Add to itinerary** to schedule it. **Close results** returns to the daily plan and keeps your query. Open **Saved places** beside the search bar to schedule a saved stop, edit notes, or remove it.

## Day optimization

The API can preview a single day's optimized order using Google Routes estimates.
The API also supports explicit approval with stale-plan protection. On the itinerary screen, choose **Optimize day**, set day bounds, optional visiting windows, and any fixed starts,
then generate and review the comparison. **Apply proposed schedule** saves the
reviewed order and times; **Cancel** keeps your saved plan. See the
[preview API contract](../engineering/api-reference.md) and [progress log](../history/development-log.md).

For native API development, configure `GOOGLE_ROUTES_SERVER_API_KEY` with a
server-only key restricted to the Routes API, enabled with billing and project
quotas. Keep it separate from the Places and browser keys. For Docker Compose:

```sh
docker compose -f compose.yaml -f compose.routing.yaml up --build
```

Absent routing credentials leave manual planning available; preview returns an
unavailable error when estimates are needed. The preview supports WALK and traffic-unaware DRIVE for up to 20 activities
plus an optional saved starting place. TRANSIT supports ten locations total and
rechecks legs at actual scheduled departures, within seven days past / 100 days
future; DST-transition days are explicitly unsupported. There are no automatic
provider retries.
Its in-memory rate limits assume one API instance and reset on restart; configure
Google project spending/quota controls as well. First-stop travel is included when
a starting place is selected. Return travel is excluded. Estimates do not verify
venue opening hours and are not guaranteed optimal.
Visiting windows are supplied by you for each preview; each complete visit must
fit within its window. These constraints are not saved as reusable opening hours.
A preview never saves changes. Applying its server-issued approval ID saves the
reviewed order and start times atomically. IDs expire after ten minutes and on API
restart; approvals support one API instance. Automated tests use a fake Routes provider; live
provider verification is still required before release.


### Optional live Routes smoke

The normal suite never calls paid Google services. After configuring a valid
Routes server key, export `GOOGLE_ROUTES_SERVER_API_KEY` and
`ROUTES_SMOKE_PLACE_IDS` (two distinct nearby Google place IDs, comma-separated),
then run from the repository’s `backend/` directory:

```sh
WAYPOINT_LIVE_ROUTES=1 go test ./internal/routing -run TestLiveGoogleRoutes -v -count=1
```

This makes 12 matrix-element requests across walking, driving, and transit. It
checks provider responses and a controlled feasible proposal; it does not replace
a live Clerk sign-in → preview → approve → reload staging journey. Credentials
must remain in local environment/secrets configuration and must never be committed.

## Travel organizer

Open **Organizer** on any trip to set a USD budget, record expenses by category, organize flight/hotel/activity reservations with confirmation references, check packing items, and manage additional destinations. In Trip planner, use the destination selector beside the search bar to search around an additional destination. All activities use the trip time zone. Existing trips start with an empty organizer. Concurrent saves use revisions; a stale tab receives a conflict and refreshes before retrying.

Choose **Itinerary → Export itinerary → Print or save PDF** for a document covering all trip days.

AI activity ideas are optional. To enable them, configure a reachable Ollama server with an installed model. Set `OLLAMA_BASE_URL` to its server URL (for example `http://host.docker.internal:11434` on Docker Desktop) and `OLLAMA_MODEL` to the installed model name. Recreate the API with `docker compose -f compose.yaml -f compose.routing.yaml up -d api`. Choose **Suggest activities** in Organizer to send the primary destination to the model. Suggestions are displayed for review and do not modify the itinerary.
