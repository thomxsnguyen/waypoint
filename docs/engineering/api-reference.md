# Waypoint API

Base path: `/api/v1`. Protected requests require `Authorization: Bearer <Clerk session token>`. Bodies use `Content-Type: application/json`; unknown fields are rejected. The verified subject identifies the actor. PostgreSQL determines access for each operation. Missing resources and disallowed trip access return `404`. The WebSocket handshake uses the separate authentication flow below.

Success: `{"data": ...}`. Deletion: `204`, no body. Errors: `{"error":{"code":"VALIDATION_ERROR","message":"..."}}`.

| Method | Path | Request / response |
| --- | --- | --- |
| GET | `/health` (outside base path) | Database readiness; `data.status: "ok"` |
| GET | `/trips?offset=0` | Up to 50 owned or shared trips, ordered by date then ID |
| POST | `/trips` | Trip fields below; returns trip, `201` |
| GET | `/trips/{id}` | Trip with `role`, `shared`, `live_revision` and `places_revision`. Guests receive an empty description. |
| PATCH | `/trips/{id}` | Any subset of trip fields; returns trip |
| DELETE | `/trips/{id}` | Delete trip and all dependent planning data |
| GET | `/places/search?trip_id=...&q=...` | 2–200 character query, destination added by API; up to 20 normalized results |
| GET | `/trips/{id}/places` | Saved places with freshly resolved `details`, or `unavailable: true` |
| GET | `/trips/{id}/places?details=false` | Saved records without provider calls (counts/metadata) |
| POST | `/trips/{id}/places` | `provider_place_id`, optional `notes`; duplicate returns existing record, `201` |
| PATCH | `/trips/{id}/places/{placeId}` | `notes`; returns updated notes |
| DELETE | `/trips/{id}/places/{placeId}` | Delete the saved place and its activities across all trip days |
| GET | `/trips/{id}/days` | Ordered days with ordered activity arrays |
| POST | `/days/{id}/activities` | Activity fields below; appends and returns activity, `201` |
| PATCH | `/activities/{id}` | Activity revision and changes to name, time, duration, notes or day. Returns the activity. |
| DELETE | `/activities/{id}?revision={revision}` | Removes activity and compacts remaining positions |
| PUT | `/days/{id}/order` | Day `revision` and `activity_ids` containing an exact permutation of that day’s IDs |

Trip example:

```json
{
  "name": "Tokyo autumn",
  "destination": "Tokyo, Japan",
  "start_date": "2026-11-12",
  "end_date": "2026-11-16",
  "timezone": "Asia/Tokyo",
  "description": "Food and museums"
}
```

Activity example:

```json
{
  "saved_place_id": "<UUID>",
  "start_time": "09:30",
  "duration_minutes": 90,
  "notes": "Buy tickets onsite"
}
```

`start_time` is optional or `null`, and `notes` defaults to empty. Pass `day_id` to move an activity within the same trip. The linked place stays the same. The same saved place may be scheduled multiple times.

A saved record returns `id`, `trip_id`, `provider_place_id`, `notes`, `details`, and `unavailable`. Resolved place details include `provider`, `provider_place_id`, `name`, `address`, nullable `location: {lat,lng}`, `external_url`, and third-party `attributions: [{name,url}]`. Search results and resolved details also include `rating` and `user_rating_count` when Google provides them. These fields use Google’s Enterprise SKU for Text Search and Place Details. [Google Places field reference](https://developers.google.com/maps/documentation/places/web-service/data-fields). Details are transient. Search and details have Google attribution in the UI.

A day returns `id`, `revision`, `date` and `activities`. Each activity returns `id`, `revision`, `name`, `day_id`, `saved_place_id`, nullable `start_time`, `duration_minutes`, `notes`, and zero-based `position`.

Responses use `Cache-Control: no-store`. `X-Request-ID` correlates structured logs. `429` includes `Retry-After: 60`. Common errors: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN_ORIGIN`, `404 NOT_FOUND`, `409 CONFLICT`, `429 RATE_LIMITED/PROVIDER_RATE_LIMIT`, `502 PROVIDER_ERROR/PLACE_UNAVAILABLE`, `503 PLACES_UNAVAILABLE/DATABASE_UNAVAILABLE`, and `500 INTERNAL_ERROR`.

Concurrent writes are serialized per trip. On a shared trip, edits and deletes require the activity revision. Reordering requires the day revision. Use the values returned by GET days. A stale revision or a missing required revision returns `409`. Keep the draft and review the latest data before explicitly submitting a new edit. Older clients may omit revisions for private trips. A failed reorder/date change rolls back the entire transaction. Authentication uses the Clerk SDK with signature, expiry/not-before, exact issuer, authorized browser origin, session identity, and optional audience checks.

## Sharing and live updates

The [collaboration plan](trip-collaboration.md) describes roles and test commands. Owners manage membership and invitations. The first other authenticated account to redeem a link gets its assigned role. The token is sent only on creation and redemption.

| Method | Path | Body and result |
| --- | --- | --- |
| GET | `/trips/{id}/sharing` | Returns members and unexpired pending invites. The response excludes tokens. |
| POST | `/trips/{id}/invites` | `{"role":"editor"}` or `{"role":"viewer"}` returns `201` with `id`, `role`, `expires_at` and `token`. |
| DELETE | `/trips/{id}/invites/{invite}` | Revoke an unused invitation. Returns `204`. |
| POST | `/trip-invites/accept` | `{"token":"…","display_name":"Sam"}` returns `trip_id` and `role`. Invalid, expired, revoked and used links return `404`. Existing members and owners receive `409`. |
| PATCH | `/trips/{id}/members/{user}` | `{"role":"viewer"}` or `{"role":"editor"}` changes the role. Returns `204`. |
| DELETE | `/trips/{id}/members/{user}` | Remove access. Returns `204`. |

Open a WebSocket to `/api/v1/trips/{id}/live` from the configured frontend origin. The first client frame must be `{"token":"<session token>"}` within five seconds. Never include the token in the URL. The server sends `{"revision":12,"role":"editor","shared":true}` on connection and when this state changes. Compare the revision to the trip’s `live_revision` and refetch through the authorized API. A revision may jump by more than one in a single transaction. The socket carries no trip contents or writes.

Close code `4401` requires fresh credentials. On `4404`, clear the trip view. On `4429`, wait a minute before reconnecting.

## v2 optimization preview

`POST /api/v1/trips/{trip}/days/{day}/optimization-preview` requires the trip
owner's session. Example body:

```json
{"travel_mode":"WALK","start_minute":540,"end_minute":1080,"fixed_activity_ids":[]}
```

Modes: WALK, DRIVE (traffic-unaware), or TRANSIT. Bounds are integer local wall-clock
minutes in the trip's IANA time zone, between 0 and 1440, with end after start.
Up to 20 activities for walking/driving; transit allows ten locations including
an optional starting place. Fixed IDs must uniquely identify this day's activities with
saved start times. Other saved times are informational and can shift in preview.

The standard `data` envelope includes day_id, timezone, travel_mode, original,
proposed, changed, savings_minutes, explanation, and assumptions. Each schedule
contains visits (`activity_id`, `start_minute`, `end_minute`), conflicts
(`activity_id`, `reason`), and travel_minutes. Unknown arrival/travel estimates
are -1. Savings is null when the original schedule is infeasible.

No saved order, times, or notes change during preview. Feasible previews include
an approval_id and expires_at; infeasible previews return null for both.
Approval IDs expire after ten minutes and become invalid on API restart.

Errors include 400 for invalid input or exceeded mode limits, 404 for a foreign trip
or nonmember day, 429 for route quotas, and 503 for unconfigured/timed-out routing.
Provider response errors use 502. Budgets are 800 elements/user/minute and 4000
per minute across replicas when Redis is configured (per instance otherwise), charged before requests (including failures); n locations (including origin)
cost n*n elements for n>=2. Transit additionally reserves 8*activity_count elements
for worst-case original/proposed leg rechecks. These are separate from existing API/Places limits.


## v2 optimization approval

`POST /api/v1/trips/{trip}/days/{day}/optimization-apply` accepts:

```json
{"approval_id":"the-server-issued-preview-id"}
```

Only the owning account can approve, for the exact trip/day. No order or times
may be supplied by the client. The server applies the preview's complete order
and start times transactionally and returns `data: {"saved": true}`. Notes,
durations, and saved-place references are preserved. No provider calls occur.

Expired, unknown, replayed, or wrong-scope IDs return 409. A changed source
snapshot also returns 409; obtain and review a new preview. Foreign trips return
404. Concurrent applies of the same source serialize so only one succeeds.

PostgreSQL migration 003 stores approvals with a ten-minute lifetime. Any API
replica can apply an approval after another replica restarts. Consumption and the
itinerary update commit together. The source snapshot includes trip metadata,
selected-day activities, and saved places.

### Optional visiting windows

Preview accepts `visiting_windows`, an array of
`{"activity_id":"…","start_minute":600,"end_minute":630}`. Each activity may
appear once and must belong to the selected day. Both integer bounds are required,
0 <= start < end <= 1440. The visit may wait until start and must finish by end;
finishing exactly at closing is allowed. Fixed starts and day bounds also apply.
Malformed/duplicate/foreign windows return 400 before any Routes call. A valid
window too short for the activity yields a conflict and no approval ID.

The response echoes supplied windows. These are user-entered constraints for the
current preview, not verified venue opening hours. They are not persisted as
reusable constraints: approval saves only the reviewed activity order/start times.
Changing a window in the UI discards its previous preview and approval.


### Starting place and transit

Optional `origin_saved_place_id` must identify a saved place owned by this trip.
Day start becomes departure from that place. Include origin-to-first-activity
travel in schedule feasibility and savings. The origin is not an extra activity;
return travel is excluded. Empty/omitted origin means start at the first activity.

For TRANSIT, the trip day and day-start minute determine departure in the trip's
IANA zone. Dates must be within seven days past / 100 days future. DST-transition
days are rejected with 400 because the local-minute model cannot distinguish
ambiguous/skipped hours. Walking/driving support 21 matrix locations (20 activities
plus origin); transit supports ten. These limits apply before provider calls.

Transit first samples a matrix, then rechecks the original/proposed route at
actual leg departure times, accounting for durations and waiting. A sampled
candidate that becomes infeasible or no longer improves a feasible original is
replaced by the rechecked original. No approval is issued for infeasible results.
The heuristic may miss a different feasible route; estimates are not guarantees.

### Travel organizer and suggestions

GET /api/v1/trips/{trip}/organizer returns revision, budget (USD cents), expenses (name, category, cents), reservations (kind, name, date, reference), packing (name, packed) and destinations (strings). PUT the complete organizer with the revision returned by GET. The revision increments on success. A stale revision returns 409; fetch the latest organizer before retrying. These endpoints require the owning user. Place search accepts an optional destination query parameter and defaults to the trip's primary destination.

Reservations can have a stable `id`, optional `source` of `paste` or `file`, a deduplication `source_hash`, `details` and an optional `cancelled` status. A flight can carry passenger names in `details.passengers` or on individual `details.segments`. Each leg can specify `departure_offset` and `arrival_offset` as `Z` or signed hours and minutes such as `-07:00`. Expenses may reference a unique `reservation_id` within the organizer and list up to 50 distinct `travelers`. Unlink expenses before removing the corresponding reservation in the same PUT.

`POST /api/v1/trips/{trip}/organizer/move` accepts `reservation_id`, `destination_trip_id` and the source organizer’s `revision`. The server locks both owned trips in UUID order and transfers the reservation ID and details in one transaction. It keeps the source expense and removes the link. Success returns the updated source organizer. An outdated source revision or duplicate reservation returns 409. Unavailable trips return 404.

`GET /api/v1/days/{day}/reservation-schedule` requires the owner. It returns `busy` and `flights` as ranges of trip-local minutes with inclusive start and exclusive end in [0, 1440]. The response includes `incomplete`, `check_in_minutes` and `transfer_minutes`. It omits private booking fields. A suggested edit uses `respect_reservations: true` on the existing activity PATCH so the server checks current bookings under the trip lock.

GET /api/v1/trips/{trip}/suggestions reports whether a model is configured. POST requests destination-based activity ideas, returning text. An unconfigured or unavailable provider returns 503. Suggestions are limited to five per user per minute.

## Background jobs

Submit to `POST /api/v1/trips/{trip}/jobs` with the trip owner's bearer token.
Every submission requires a UUID in `request_id`. Retry the identical payload
with that UUID after a connection failure. HTTP 202 returns `{"data":{"id":"…"}}`.
Reusing the UUID with different input returns 409. A disabled worker deployment
returns 503 on submission.

| kind | Additional fields | Committed effect |
| --- | --- | --- |
| generate | None | Distributes unscheduled saved places across empty days. |
| optimize | day (itinerary day UUID) | Schedules a feasible walking route within 09:00–18:00, preserving fixed starts. |
| gmail | message_id (Gmail API ID), date (YYYY-MM-DD), category (Hotel, Flight or Activity) | Adds a reservation from the message subject. Reimporting the same message ID for the trip skips the insert. |

`GET /api/v1/trips/{trip}/jobs` returns `data.enabled` and the 50 most recent
jobs. Each item has `id`, `kind`, `status`, and `detail`. The status is
`queued` until the worker commits `completed` or `failed`. The API request ID
in the response header identifies the submission in the API logs. Its log entry
carries the job UUID used in worker logs.
