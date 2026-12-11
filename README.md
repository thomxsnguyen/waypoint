# Waypoint

Waypoint is a personal trip planner built with Next.js, Go, and PostgreSQL. Discover places on a map, plan each day with walking, driving, or transit estimates, and keep reservations, expenses, and packing lists with the trip.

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

## Repository guide

| Directory | Contents |
| --- | --- |
| [frontend](frontend/) | Next.js app, React components, and browser tests |
| [backend](backend/) | Go API, database migrations, and backend tests |
| [docs](docs/) | Project scope, implementation notes, and change history |
| [.github/workflows](.github/workflows/) | Continuous integration |

## Documentation

- [Day optimization and travel organizer](docs/product/trip-planning.md)
- [Running the test suites](docs/engineering/testing.md)
- [Architecture and behavior](docs/engineering/architecture.md) and [API contract](docs/engineering/api-reference.md)
- [Deployment, backups, and recovery](docs/operations/deployment-and-recovery.md)
- [Project scope](docs/product/project-scope.md) and [MVP implementation guide](docs/engineering/mvp-implementation-plan.md)

**Release status:** Local live Places lookup and walking, driving and transit smoke checks passed on December 1, 2026. The deployed signed-in journey and production operations checks remain open. See the [v2 validation record](docs/history/v2-release-validation.md) for evidence, limits, and remaining gates. Production release requires working Clerk/Google configuration, a deployment target, and a signed-in staging smoke test. Automated browser tests use external-service doubles and a real Go API/PostgreSQL database; they do not prove a live Clerk login or Google billing/key configuration.

For two load-balanced API replicas, Redis, asynchronous trip planning and Gmail reservation imports, see [distributed deployment and worker recovery](docs/operations/distributed.md).
