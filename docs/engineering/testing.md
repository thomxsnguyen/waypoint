# Testing

Use a **separate test database**. Tests create and drop unique schemas; they never reset your development schema. The browser harness additionally requires a database name ending in `_test`.

```sh
docker run --name waypoint-test-db \
  -e POSTGRES_USER=waypoint -e POSTGRES_PASSWORD=waypoint_test \
  -e POSTGRES_DB=waypoint_test \
  -p 127.0.0.1:55432:5432 -d postgres:17-alpine

export TEST_DATABASE_URL='postgres://waypoint:waypoint_test@localhost:55432/waypoint_test?sslmode=disable'

cd backend
go test -race ./...
go vet ./...

cd ../frontend
npm ci
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Without `TEST_DATABASE_URL`, Go integration tests explicitly skip; unit tests still run. CI supplies PostgreSQL and runs all checks, including the browser journey. The browser test starts its own servers at ports **3100** and **18080**, so keep those ports free. It tests persistence, multi-day editing, map/card selection in both directions, reorder, sign-out/sign-in, ownership isolation, mobile width, and deletion. No paid provider calls are made.

Test authentication lives in a separate Go executable behind the `e2e` build tag and a development-only frontend alias. The production API has no test-token branch. `WAYPOINT_E2E=1` is rejected for production builds, and CI checks that test login strings are absent from production bundles.

Go tests also exercise real RSA-signed session tokens through Clerk's official verifier, including signature, expiry, issuer, audience, origin, and signing-key rotation. Provider contract tests assert outbound Google requests and field mapping without calling Google.
