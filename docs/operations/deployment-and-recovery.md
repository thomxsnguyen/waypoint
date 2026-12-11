# Deployment and recovery

For the ECS deployment, shared Redis, SQS and worker recovery, follow the [distributed operations runbook](distributed.md).

For the base profile, deploy the two Dockerfiles as separate services with PostgreSQL 17. Frontend `NEXT_PUBLIC_*` values are **build-time** values; rebuild when they change. Supply the Clerk secret to both runtime services. The API needs `DATABASE_URL`, `AUTH_ISSUER`, `CORS_ALLOWED_ORIGIN`, and the server Places key. Use TLS for the browser/API and database connection, set the exact HTTPS frontend origin, and keep database access private. Compose binds services to loopback for local development; configure ingress for your deployment.

Before release, complete the deployment checklist in the implementation guide: configure production auth origins, restricted keys, quotas/alerts, log access, backups, and a real sign-in → search → save → schedule → reload → sign-out/sign-in staging smoke test. Verify a second account cannot open the first account's trip. Check Google attribution and map selection with live data. Review the public `/terms` and `/privacy` pages for your deployment's operator and retention policy.

The API emits structured JSON request count/status/duration records and provider-failure logs; it does not log tokens or note bodies. `/health` checks PostgreSQL and any configured Redis connection. Shutdown drains requests for up to ten seconds. Deployment monitoring and backup retention are operator configuration, not additional application services.

Back up before migrations and on a regular schedule. Example with separately configured database URLs:

```sh
pg_dump --format=custom --file=waypoint.dump "$DATABASE_URL"
# Restore only into a NEW, empty recovery database:
pg_restore --no-owner --dbname="$RECOVERY_DATABASE_URL" waypoint.dump
```

Test restores before relying on backups. The down migration drops all planning tables and is intended only for disposable databases; for production, restore a tested backup or apply a forward repair migration. If deliberately rolling back a disposable database, apply down migrations in descending order (003, 002, then 001) and delete each matching schema_migrations version in the same transaction.

## Provider references

Implementation follows [Clerk's Next.js integration](https://clerk.com/docs/nextjs/getting-started/quickstart) and [official Go session verification](https://clerk.com/docs/guides/sessions/verifying), plus [Google Places field masks](https://developers.google.com/maps/documentation/places/web-service/choose-fields), [storage/attribution policies](https://developers.google.com/maps/documentation/places/web-service/policies), and [advanced map markers](https://developers.google.com/maps/documentation/javascript/advanced-markers/basic-customization). Review provider terms for your billing region before deployment.
