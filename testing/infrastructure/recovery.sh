#!/usr/bin/env bash
# Exercise the production API and worker binaries using disposable local infrastructure.
set -euo pipefail
cd "$(dirname "$0")/../.."
scratch=$(mktemp -d)
project="waypoint-drill-$(date +%s)-$$"
# Synthetic credentials satisfy startup validation. This drill calls only health endpoints.
export POSTGRES_PASSWORD=drill CLERK_SECRET_KEY=sk_test_drill
export AUTH_ISSUER=https://drill.example NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_drill
export GOOGLE_ROUTES_SERVER_API_KEY= GOOGLE_MAPS_SERVER_API_KEY= ROUTE_CACHE_TTL=0
cat > "$scratch/ports.yaml" <<'YAML'
services:
  proxy:
    ports: !override ["127.0.0.1::8080"]
YAML
compose=(docker compose --env-file /dev/null -p "$project" -f compose.yaml -f compose.distributed.yaml -f "$scratch/ports.yaml")
cleanup() {
  code=$?
  if (( code != 0 )); then
    "${compose[@]}" logs --tail 20 api worker queue >&2 || true
    "${compose[@]}" logs proxy | grep -E "upstream| 5[0-9]{2} " >&2 || true
  fi
  "${compose[@]}" down --volumes --remove-orphans
  rm -rf "$scratch"
}
trap cleanup EXIT
sql() { "${compose[@]}" exec -T db psql -X -Atq -v ON_ERROR_STOP=1 -U waypoint "$@"; }
await_sql() {
  local query=$1 expected=$2 seconds=$3 deadline=$((SECONDS + $3))
  while (( SECONDS < deadline )); do
    if [[ $(sql -c "$query") == "$expected" ]]; then return 0; fi
    sleep 1
  done
  echo "Timed out after $seconds seconds waiting for $expected from $query" >&2
  return 1
}
services=(proxy)
if [[ ${1:-} != --api-only ]]; then services+=(worker); fi
"${compose[@]}" up -d --build --wait "${services[@]}"
url="http://$("${compose[@]}" port proxy 8080)/health"
curl --fail --silent --show-error "$url"
replicas=$("${compose[@]}" ps -q api)
[[ $(printf '%s\n' "$replicas" | wc -l) -eq 2 ]]
curl --fail --silent --show-error "${url}z"
python3 testing/infrastructure/failover.py "${url%/health}/readyz" docker kill "$(head -n 1 <<< "$replicas")"
if [[ ${1:-} == --api-only ]]; then exit 0; fi

# A sequence increment survives rollback. It proves the first worker entered the
# write, and lets the replacement worker complete without the injected delay.
sql <<'SQL'
INSERT INTO users(auth_provider_id) VALUES ('drill');
INSERT INTO trips(user_id,name,destination,start_date,end_date,timezone)
  SELECT id,'Recovery drill','Tokyo',current_date,current_date,'UTC' FROM users;
INSERT INTO itinerary_days(trip_id,date) SELECT id,current_date FROM trips;
INSERT INTO saved_places(trip_id,provider_place_id) SELECT id,'drill-place' FROM trips;
CREATE SEQUENCE drill_attempt;
CREATE FUNCTION delay_first_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF nextval('drill_attempt')=1 THEN PERFORM pg_sleep(25); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER interrupt_generation BEFORE INSERT ON activities FOR EACH ROW EXECUTE FUNCTION delay_first_write();
INSERT INTO trip_jobs(trip_id,request_id,kind,input)
  SELECT id,gen_random_uuid(),'generate','{"kind":"generate"}' FROM trips;
SQL
await_sql 'SELECT is_called FROM drill_attempt' t 45
worker=$("${compose[@]}" ps -q worker)
docker kill "$worker" >/dev/null
[[ $(sql -c 'SELECT count(*) FROM activities') == 0 ]]
started=$SECONDS
docker start "$worker" >/dev/null
await_sql 'SELECT status FROM trip_jobs' completed 150
[[ $(sql -c 'SELECT count(*) FROM activities') == 1 ]]
[[ $(sql -c 'SELECT last_value FROM drill_attempt') == 2 ]]
echo "Recovered in $((SECONDS-started)) seconds after restart. Two write attempts produced one committed activity."

# Restore a stopped writer's committed state into a separate database. This
# exercises the PostgreSQL dump format with the same server major version.
sql -c 'DROP TRIGGER interrupt_generation ON activities; DROP FUNCTION delay_first_write(); DROP SEQUENCE drill_attempt;'
"${compose[@]}" exec -T db pg_dump -U waypoint -Fc waypoint > "$scratch/waypoint.dump"
"${compose[@]}" exec -T db createdb -U waypoint waypoint_restored
"${compose[@]}" exec -T db pg_restore -U waypoint --exit-on-error --single-transaction -d waypoint_restored < "$scratch/waypoint.dump"
check="SELECT j.id||'|'||j.status||'|'||a.id||'|'||p.provider_place_id FROM trip_jobs j JOIN activities a USING(trip_id) JOIN saved_places p ON p.id=a.saved_place_id"
original=$(sql -c "$check")
[[ -n $original && $(sql -d waypoint_restored -c "$check") == "$original" ]]
echo "Logical restore preserved the completed job, its trip's activity and the saved place."
