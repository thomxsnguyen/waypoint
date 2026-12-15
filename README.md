# Waypoint

Waypoint is a trip planner with a Go API, PostgreSQL, and a Next.js client. Travelers save places, schedule activities, and queue itinerary generation, walking-route optimization, and reservation imports.

For the browser suite and traveler audit, see [Testing](TESTING.md), [Feature coverage](FEATURE_COVERAGE.md), [Usability](USABILITY_REPORT.md), [Performance](PERFORMANCE_REPORT.md) and [Bug report](BUG_REPORT.md).

## Backend and infrastructure

The distributed deployment runs two API replicas and an independently scalable worker service. PostgreSQL records accepted work and commits each trip change alongside its job outcome. SQS delivers job IDs. Redis shares rate limits across replicas. Terraform defines the AWS networking rules, HTTPS load balancer, ECS services, queues, cache and CloudWatch monitoring. [Deployment and operating guide](docs/operations/distributed.md)

**Run the recovery drill** with Docker Compose 2.24.4 or newer from the repository root.

```sh
testing/infrastructure/recovery.sh
```

The drill uses synthetic trip data, a local SQS emulator and an isolated database. It stops one API replica, kills a worker during an itinerary write, and restores the resulting database into a fresh database. It checks the committed job and activity and removes its temporary stack. No cloud account or provider keys are needed.

**Verified locally on December 10, 2026.** The remaining API replica served a health request after its peer stopped. The worker recovered 90 seconds after restart, consistent with the queue visibility timeout. Two write attempts produced one committed activity. A logical restore into a fresh database preserved the job, activity and saved-place relationship. AWS staging deployment remains pending.

## Run locally

Prerequisites: Docker Compose. For native development: Go 1.26+, Node.js 24+, npm, and PostgreSQL 17.

1. For a fresh checkout, copy `.env.example` to `.env` if you do not already have one.
2. Create a Clerk application with **personal accounts enabled**. Set `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `AUTH_ISSUER` (the exact `https://…clerk.accounts.dev` issuer for development, without a trailing slash). Allow `http://localhost:3000` as your frontend origin. Clerk provides registration, sign-in, and sign-out. Default Clerk session tokens need no custom JWT template. Set `AUTH_AUDIENCE` only if you also add the matching `aud` claim in Clerk.
3. Enable **Places API (New)** and **Maps JavaScript API** in your Google Cloud project with billing. Set `GOOGLE_MAPS_SERVER_API_KEY` and `NEXT_PUBLIC_MAPS_BROWSER_API_KEY`. Use separate keys: restrict the server key to Places and your server environment; restrict the browser key to Maps JavaScript and your frontend referrers. Set provider quotas/budget alerts. `DEMO_MAP_ID` works for development; supply your own map ID for release.
4. Run:

```sh
docker compose up --build
```

Open **http://localhost:3000**. API health: **http://localhost:8080/health**. Sign in, create a trip, save some places, and add them to itinerary days. The PostgreSQL volume survives normal `docker compose down` and restarts. `docker compose down -v` destroys local data.

Keys are intentionally not supplied. The API refuses to start without authentication configuration. Missing Google credentials produce an unavailable state while existing itinerary data remains editable. The browser uses only publishable keys; server secrets are never public environment variables.

### Native development

Start PostgreSQL yourself or use the isolated container pattern below (use a separate `waypoint` database for development). Export the root `.env` for the backend, and copy the needed `NEXT_PUBLIC_*` values plus `CLERK_SECRET_KEY` into `frontend/.env.local`.

```sh
# Shell 1, from repository root (after configuring .env)
set -a
. ./.env
set +a
cd backend
go run ./cmd/api

# Shell 2
cd frontend
npm ci
npm run dev
```

The API applies numbered migrations transactionally at startup, with a database advisory lock to serialize runners. No manual schema setup is required.

## Plan a trip together

Open an owned trip in [My trips](http://localhost:3000/trips) and select **Share**. Choose **Editor** or **Viewer**, select **Create link**, then **Copy link**. Send it privately. The link expires in seven days and the first other signed-in person to join uses it up. Invitations are shared manually. A localhost link works in another browser profile on the same computer.

Editors can add places and change the itinerary. Viewers can follow along. Both can see the notes on activities and saved places. The Organizer, bookings, expenses and trip description remain private. Use **Share** again to change a role, remove access or revoke an unused link.

Saved changes appear automatically. If another traveler updates the same activity while you edit it, review the latest version, choose **Combine with my edits**, then check the fields before saving again.

See the [implementation plan and local proof runs](docs/engineering/trip-collaboration.md) and [API contract](docs/engineering/api-reference.md#sharing-and-live-updates).

## Planning shortcuts

Start at [Plan a trip](http://localhost:3000/plan). Try “I want to visit Japan for a week in April with my girlfriend. Budget is $3,000.” Review the suggested start date and change it before saving. An explicit total in dollars seeds the Organizer’s USD budget. Waypoint does not check live prices or enforce a spending cap.

- **Help me choose** offers a few destination ideas. **Skip this question** handles one answer. **Use suggested details** fills in missing dates, trip length and party size for review. The defaults are a week from today, three days and one traveler when no group is specified.
- **Add bookings first** opens the Organizer before generating activities. Add reservations manually or review a Gmail message, pasted confirmation, PDF or screenshot. Then choose **Plan open days**. The planner leaves existing itineraries alone and continues past days with no room for another stop.
- **Plan this day** fills an empty day around timed bookings. For manual flights, enter both times in the trip’s time zone and include the arrival date. Imported flight legs use local airport clocks. A date without a time stays visible and leaves the schedule open. Hotel check-in and check-out reserve separate time slots.
- **Add to Day** saves a place and schedules a flexible one-hour visit in one step. Repeating the action preserves an existing visit on that date. Use the activity editor for a second visit. On phones the previous and next day buttons stay in reach while scrolling the itinerary.

Automatic plans leave 15 minutes around timed bookings other than flights. For flights they allow two hours for check-in and an hour each way for airport transfers. Between newly generated stops they estimate travel from straight-line distance at 30 km/h, rounded up to five minutes with a 15-minute minimum. Without coordinates they use 15 minutes. Allow extra time for traffic, airport procedures and transfers.

After setting up the [isolated test database and browsers](TESTING.md#reproduce-the-regression), run the planning and booking checks locally. The tests use synthetic travelers, messages and place results, and verify saved data through the Go API and PostgreSQL.

```sh
(cd frontend && QA_RUN=planning npm run test:e2e -- ease.spec.ts planner.spec.ts reservation-schedule.spec.ts)
# 8949042 · Chromium, Firefox and WebKit · 48 passed (43.6s)

(cd frontend && QA_RUN=bookings npm run test:e2e -- ease.spec.ts reservation-schedule.spec.ts planner.spec.ts ai-intake.spec.ts booking-qa.spec.ts)
# 04c9977 · Chromium, Firefox and WebKit · 111 passed (2.7m)
```

In the [booking-first test](frontend/tests/ease.spec.ts), the seven-day trip kept its $3,000 budget and 10:00–11:30 lunch. Day one’s visits started at 09:00 and 11:45. The [overnight flight test](frontend/tests/reservation-schedule.spec.ts) left two travel days free of new activities, then planned the first visit at 11:30 after a 10:30 landing.

## Repository guide

| Directory | Contents |
| --- | --- |
| [frontend](frontend/) | Next.js app, React components, and browser tests |
| [backend](backend/) | Go API, database migrations, and backend tests |
| [infra/aws](infra/aws/) | Terraform deployment, CloudWatch monitoring and infrastructure tests |
| [testing/infrastructure](testing/infrastructure/) | Repeatable failover, redelivery and restore drill |
| [docs](docs/) | Project scope, implementation notes, and change history |
| [.github/workflows](.github/workflows/) | Continuous integration |

## Documentation

- [Day optimization and travel organizer](docs/product/trip-planning.md)
- [Running the test suites](docs/engineering/testing.md)
- [Architecture and behavior](docs/engineering/architecture.md) and [API contract](docs/engineering/api-reference.md)
- [Deployment, backups, and recovery](docs/operations/deployment-and-recovery.md)
- [Project scope](docs/product/project-scope.md) and [MVP implementation guide](docs/engineering/mvp-implementation-plan.md)

**Release status:** Local live Places lookup and walking, driving and transit smoke checks passed on December 1, 2026. The deployed signed-in journey and production operations checks remain open. See the [v2 validation record](docs/history/v2-release-validation.md) for evidence, limits, and remaining gates. Production release requires working Clerk/Google configuration, a deployment target, and a signed-in staging smoke test. Automated browser tests use external-service doubles and a real Go API/PostgreSQL database; they do not prove a live Clerk login or Google billing/key configuration.

## Local proof runs

### Day approval · 6ac1101

Assistant preview → PostgreSQL pending row → authenticated confirmation → trip lock → conditional consumption + itinerary write → commit.

With TEST_DATABASE_URL exported for disposable PostgreSQL 17, run from backend:

```sh
go test ./internal/httpapi -run '^TestApprovalProof$' -count=1 -v
```

Measured output: `race=map[204:1 409:49] replays=10 activities=1`.
The assistant-plan JSON fields approval_id and idempotency_key select the stored preview. Pending previews expire after 30 minutes. A winning key replays the empty 204 response. Legacy direct visit submissions retain their original behavior.

### Shared Redis · 2a32910

Alternating HTTP requests → two Go processes → shared Redis Lua counters + PostgreSQL. Authentication and place search use test doubles.

From backend with TEST_DATABASE_URL and TEST_REDIS_URL exported, use a fresh isolated Redis 7 database per run (the global counter lives for 60 seconds).

```sh
go test ./internal/httpapi ./internal/routing -run '^TestRedis(Proof|MatrixAndSharedBudget)$' -count=1 -v
```

Local output for one user followed by ten users making 210 place searches each:

```text
replicas=[map[200:120 429:30] map[200:120 429:30]] accepted=240 rejected=60
replicas=[map[200:1000 429:50] map[200:1000 429:50]] accepted=2000 rejected=100
--- PASS: TestRedisProof (2.69s)
--- PASS: TestRedisMatrixAndSharedBudget (0.01s)
```

The cache test uses two Redis clients and a synthetic route provider. Route caching is opt-in.

### Local Nginx failover · AWS ALB verification pending

Client → Nginx → two Go API containers → PostgreSQL + Redis. GET /healthz checks liveness. GET /readyz and the existing /health check PostgreSQL and configured Redis. Terraform points ALB health checks at /readyz.

From the repository root with Docker Compose and Python 3:

```sh
bash testing/infrastructure/recovery.sh --api-only
```

The drill sends 20 GET /readyz requests per second with no client retries, kills one API container after five seconds and measures the next ten seconds and final five seconds separately. It exits nonzero on any failure. Latencies include failed requests. These probes measure dependency readiness, not authenticated trip operations.

At 6e2043d, the kill request at 2026-12-13 08:06:57 UTC produced two HTTP 504 responses while Nginx connected to the removed container.

```text
before requests=100 failed=0 p95_ms=50.13
during requests=200 failed=2 p95_ms=3.88
after requests=100 failed=0 p95_ms=3.88
total=400 failed=2
```

At 5889e5a with a 50 ms local upstream connect timeout, the kill request at 2026-12-13 08:07:52 UTC produced the following single-run result. Earlier 300 ms trials varied from zero to two failures.

```text
before requests=100 failed=0 p95_ms=3.75
during requests=200 failed=0 p95_ms=5.37
after requests=100 failed=0 p95_ms=4.96
total=400 failed=0
```

### Bookings and trip costs

In **Overview** or **Organizer**, choose **Paste or upload** to review a confirmation without signing in to Gmail. Paste the text or select a PDF, PNG or JPEG. PDF.js reads embedded text and Tesseract reads screenshots and scanned pages in the browser. The build copies decoder files from npm packages to the same origin. The file limit is 10 MiB and the PDF limit is 10 pages. OCR uses English. The parser also recognizes selected Spanish, French and German labels and month names in text. Ambiguous numeric dates need review.

Choose individual reservations before saving. Waypoint can separate confirmations with distinct locators or headings and group multiple legs of one flight booking. A matching destination, airport or date can suggest an owned trip. When one booking is selected, you can choose the suggested trip instead of the open one. Ties have no recommendation.

In **Organizer**, search by passenger, reference, provider, date or airport and filter by booking type or cancellation. Use **Move** to transfer a booking between trips you own. **Edit → Departure and arrival** lets you review passengers for each flight. A manual flight uses one passenger list.

When Waypoint finds a total, **Add to budget** offers to record it as an expense. Review the amount in USD and optionally split it evenly by name. Extra pennies go to the first names in order. Foreign amounts require a USD amount from you. A linked booking can be charged once per trip. Review a matching unlinked expense before adding another. Moving or removing a booking keeps any expense in the original budget and removes its booking link. A cancellation leaves the charge in place for refund review.

### Optional Gmail booking import

See the [original booking audit](BOOKING_AUDIT.md) for the baseline and [current checks](TESTING.md#reservation-regression) for the follow-up. To correct a saved reservation, open **Organizer → Edit**. Removing a reservation requires confirmation and only changes Waypoint. The organizer has a 2 MiB limit including generated fields.

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in your Google Cloud project. Configure the OAuth consent screen for `https://www.googleapis.com/auth/gmail.readonly` and add your account as a test user during testing.
2. Create a **Web application** OAuth client. Add `http://localhost:3000` as an authorized JavaScript origin, plus the exact HTTPS origin for any hosted deployment.
3. Set `NEXT_PUBLIC_GMAIL_CLIENT_ID` in the root `.env` to the public client ID. Never put a client secret there. Rebuild with `docker compose up -d --build --no-deps web` using your usual Compose overlays.
4. Open a trip’s Overview or Organizer, choose **Import from Gmail**, then **Connect Gmail**. Review the proposed fields and select only the bookings you want.

The [Google browser token flow](https://developers.google.com/identity/oauth2/web/guides/use-token-model) grants mailbox-wide read access. Opening the importer again while connected repeats the last search automatically. The short-lived token stays in memory on the trip page. There is no offline sync. Review [Google’s restricted scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) before public deployment.

- **This trip** starts with the destination and any additional destinations in the Organizer. [Gmail search](https://developers.google.com/workspace/gmail/api/guides/filtering) can match a place in the message body as well as the subject. For Mammoth Lakes, Waypoint also includes Mammoth and June Lake. The search also includes airport codes from a local [OurAirports](https://ourairports.com/data/) index of scheduled-service municipalities and a few metro aliases, such as NRT for Tokyo. City names can be ambiguous. There is no general radius search. Trip dates do not restrict the search.
- **All bookings** searches across destinations. Use it if the confirmation mentions only a property, a nearby town or an airport. Both modes look for booking evidence and exclude Gmail Promotions. A destination mention alone is insufficient for import.
- **Flights** searches across destinations. Leave the field empty or narrow by airline, booking site, airport code or confirmation code. Full airline names such as **Air Seoul** match a phrase or sender domain so a flight to Seoul on another airline is less likely to appear.
- **Stays** finds lodging across destinations. Type two or more characters for provider suggestions. A search for Rakuten Travel includes its sender domain. A sub-brand such as Hampton Inn keeps the brand name in the query.
- Entering a confirmation code of 5–24 letters, numbers or hyphens containing a digit searches for that exact code across destinations and categories. Waypoint still checks the returned messages for travel details.

#### Reviewing a flight

Waypoint reads [structured flight reservations](https://developers.google.com/workspace/gmail/markup/reference/flight-reservation) and common English itineraries from the message body. Each leg can include the airports, carrier, flight number, cabin, seat, and local departure and arrival dates and times. A matching confirmation code can combine outbound and return receipts. A boarding pass without a code can match by airport pair, flight number and departure date when known passenger names are compatible. Different known references stay separate.

The importer recognizes specific timetable formats from Air Premia, Chase Travel, Trip.com and Priceline. It can also group Korean-language e-ticket notices from Air Seoul by reference. If the schedule appears only in an attachment, download the ticket and use **Paste or upload**.

Booking cards use locally stored logos for supported providers. If a travel agency issued a ticket, the preview shows the agency alongside the airline. Unknown providers get a category icon. No image URLs from the email are loaded.

1. Check the airport codes and dates in the preview. The date hint checks whether any departure or arrival falls within the trip. It does not verify the destination or booking status.
2. Select the reservation. Use **Edit details → Departure and arrival** to correct the local dates or times, then **Import selected**. If the email lacks a recognizable route, you may see a basic flight reservation instead. Attachments are skipped.
3. Open **View details** in Overview or Organizer to see the legs and copy the confirmation code. **Manage flight** opens the airline’s lookup page for supported single-carrier itineraries (United, American, Delta, Southwest, Alaska and JetBlue). The link contains no passenger information or booking code.

The itinerary displays each airport’s local date and time. Go converts flights to the trip clock before planning. It uses an explicit UTC offset first, then the [airport time zone directory](backend/internal/domain/airport_zones.LICENSE). A repeated hour uses the wider interval if the offset is missing. Unknown airports and nonexistent local times trigger a review message when a flight is listed. A known endpoint still protects part of the day. Check incomplete flights before planning.

For a matching airport city or code, the arrival day stays clear until landing plus an hour and the departure day stays clear from three hours before takeoff. If the destination is a region or a manual flight has no airport, first-day arrivals and last-day departures use those rules. Other flights reserve the elapsed journey and buffers. Same-ticket connections of up to 12 hours at the same intermediate airport are blocked. These estimates have no traffic or live carrier data.

Run another search or paste a notice to review changes. An explicit cancellation or schedule change with a unique matching type and code can update an existing reservation after approval. Check ambiguous notices and multi-leg cancellations with the provider. **Refresh from Gmail** fills missing details. It does not continuously monitor the inbox, rebook or cancel anything with a provider.

If an existing activity overlaps a flight, the **Trip planner** suggests a free time between 08:00 and 21:00 in the trip time zone or recommends another day. The editor lets you review the suggestion before saving. The API checks reservations again on save. When a hotel appointment overlaps a flight or transfer, Waypoint suggests arranging a different check-in or checkout with the property. Cancelled bookings stop blocking the schedule.

#### Search and privacy

The importer requests up to 200 IDs per page and follows older pages automatically. It skips saved IDs and reuses parsed results in memory for the current connection. For 50 or more matches it checks subjects first, switching to direct reads if too few subjects can be ruled out. The tab budgets 5,400 [Gmail API quota units](https://developers.google.com/workspace/gmail/api/guides/quotas) per rolling minute across searches and refreshes. Other tabs and apps may also use quota.

Waypoint retries a request twice with [backoff](https://developers.google.com/workspace/gmail/api/guides/handle-errors) if Gmail returns a temporary limit error or an incomplete response. A valid search with zero matches finishes immediately. If retries run out, choose **Resume search** to retry the missing page or message while keeping your selections. **Stop search** also keeps completed results available for review. Resume works with the same filters on that page while the connection is valid. Changing the search, closing the review or reloading the page clears the resume point. Only bookings you select and import are saved.

A dated check-in and checkout can identify a stay even when the subject is generic. The [stay directory](frontend/lib/stay-sites.ts) maps 269 domains to names from the December 2026 Waypoint Stay Booking Directory. These are matching hints. A portal such as Chase Travel can send several kinds of mail, so a stay needs lodging evidence such as check-in and checkout fields. Missing details, unusual sender domains and generic subjects can cause missed matches. Sender matches do not verify a reservation or authorize links in emails.

Review the suggestions and choose **Import selected**. Editing is optional. Waypoint recognizes ISO dates and English month names with a year. For a range like Nov 20–22 it may suggest a year based on the message timestamp. Check the estimated year before saving. You can also save a booking without a date. The organizer stores the approved fields, including any identified provider, and a hash of the message ID. Email bodies stay in the browser. Gmail attachments are skipped. You can choose the file directly in **Paste or upload**.

Within a trip, Waypoint groups matching message IDs and confirmations with the same type and normalized reference. If a code is missing, it compares the type, subject and date or stay range, keeping different known providers separate. A second confirmation may supply missing details. Review requests are skipped.

With the [disposable test database](TESTING.md) configured, run the booking checks from the repo root. The tests use simulated Google responses and the real local organizer API and PostgreSQL.

```sh
cd frontend && QA_RUN=provider-suite npm run test:e2e -- gmail-flights.spec.ts flight-details.spec.ts reservation-schedule.spec.ts organizer.spec.ts gmail.spec.ts gmail-recovery.spec.ts booking-qa.spec.ts stay-providers.spec.ts booking-layout.spec.ts priceline-flight.spec.ts
```

Local result for `7c5e776` across the Chromium, Firefox and WebKit projects was `198 passed (2.6m)`. The provider tests checked logo rendering, separate airline and agency bookings, duplicate passenger tickets, and the difference between counter hours and departure times. The round-trip fixture combined a boarding pass, an outbound confirmation and a structured return receipt into one reviewed booking with two legs. It checked zero saves before approval, one organizer write on import, a preserved arrival-time edit after refresh and no repeat import. A fixture with 137 promotional messages and three confirmations required 140 subject reads and three full reads. Repeating the search made one list request and zero additional message reads. A separate test simulated repeated 403 rate limits and verified that resuming kept the edited, selected booking. These tests measure importer behavior with fixtures. They do not measure live inbox coverage.

On **View details**, an imported stay can include check-in and checkout dates and times, guests, address, total, and a provider reservation link. **Refresh from Gmail** looks for matching confirmations and fills gaps in an existing saved record. It does not check live booking status. Only supported provider URLs with recognized paths appear as direct links. Airbnb Trips is a general fallback. **Find original in Gmail** searches for the reference or subject.
