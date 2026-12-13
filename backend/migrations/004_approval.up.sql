ALTER TABLE optimization_approvals
 ADD COLUMN status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','consumed')),
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN consumed_at timestamptz,
 ADD COLUMN idempotency_key text,
 ADD COLUMN response_status integer;
