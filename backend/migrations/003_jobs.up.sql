CREATE TABLE optimization_approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
 expires timestamptz NOT NULL, payload jsonb NOT NULL
);
CREATE INDEX ON optimization_approvals(expires);
CREATE TABLE trip_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
 request_id uuid NOT NULL, kind text NOT NULL, input jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued', detail text NOT NULL DEFAULT '',
 attempts integer NOT NULL DEFAULT 0, dispatch_after timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(trip_id,request_id)
);
CREATE INDEX ON trip_jobs(dispatch_after) WHERE status='queued';
CREATE TABLE imported_messages (
 trip_id uuid REFERENCES trips ON DELETE CASCADE, message_id text NOT NULL, PRIMARY KEY(trip_id,message_id)
);
