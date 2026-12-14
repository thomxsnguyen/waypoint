# Architecture and behavior

- `backend/internal/domain`: DTOs and validation.
- `backend/internal/store`: parameterized SQL, ownership, transactions, and persistence policies.
- `backend/internal/auth`: Clerk session verification adapter.
- `backend/internal/places`: Google Places adapter with narrow field masks and timeouts.
- `backend/internal/httpapi`: REST handlers, JSON errors, authentication, CORS, rate limits, and request logs.
- `backend/migrations`: embedded up migration, explicit destructive down migration.
- `frontend/app`: trip list, dashboard, discovery, and itinerary routes.
- `frontend/components`: forms, shared session, and Google map integration.

The API resolves each requested resource to its trip, including day and activity IDs. The owner manages settings and access. Editors can change the schedule and add places. Viewers have read access to the shared itinerary and places. See [trip collaboration](trip-collaboration.md) for private data boundaries and live updates. Composite foreign keys prevent cross-trip activity references. Mutations lock the trip row so date edits, place removal, appends, reorders, and deletions cannot race across tabs. Reordering requires an exact permutation and preserves contiguous positions. Version checks reject stale updates with `409`. PostgreSQL change counters drive authenticated WebSocket notifications. Redis Pub/Sub wakes other replicas after a successful write.

Dates are calendar dates; activity times are local wall-clock values in the trip's IANA time zone. Trip dates expand automatically. Shortening a range that contains activities returns `409`. Activity ordering is authoritative; entering a time does not reorder anything. Activities ending after midnight show a warning without moving days. Manual editing does not automatically resolve conflicts; the optional v2 preview checks day bounds, fixed starts, and supplied visiting windows before approval.

Saved places store Google place IDs and user-created notes only. Display details and coordinates are resolved on reads and are not persisted. Missing provider details preserve saved places/activities and omit unavailable markers. Repeated saves return the existing row without replacing notes. Removing a saved place deletes its activities across all trip days and preserves the order of remaining activities. Removing a trip deletes all its dependent planning data.

Limits: 366 days per trip, 100 saved places per trip, 100 activities per day, 1–1,440 minute durations, 5,000-byte notes/descriptions, 20 search results per query, and 50 trips per list page. HTTP bodies are capped at 32 KiB. Lookup concurrency is bounded at five; provider requests have timeouts. In-process limits allow 240 API requests per user/minute and 240 place lookups per user/minute, with a 2,000/minute global provider cap. Configure lower Google project quotas as appropriate; the base Compose profile runs one API instance. The distributed profile shares quotas in Redis and approvals in PostgreSQL. See [worker delivery and deployment](../operations/distributed.md).

API contract: [API reference](api-reference.md).
