CREATE TABLE bank_items (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  item_id text NOT NULL UNIQUE,
  account_id text NOT NULL,
  token bytea NOT NULL,
  cursor text NOT NULL DEFAULT '',
  next_sync timestamptz NOT NULL DEFAULT now(),
  last_sync timestamptz,
  sync_error boolean NOT NULL DEFAULT false
);
CREATE TABLE bank_rules (
  trip_id uuid PRIMARY KEY REFERENCES trips ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES bank_items(item_id) ON DELETE CASCADE
);
CREATE TABLE bank_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  item_id text NOT NULL,
  provider_id text NOT NULL,
  merchant text NOT NULL,
  purchased date NOT NULL,
  cents bigint NOT NULL,
  currency text NOT NULL,
  pending boolean NOT NULL,
  category text NOT NULL,
  trip_id uuid REFERENCES trips ON DELETE SET NULL,
  excluded boolean NOT NULL DEFAULT false,
  UNIQUE(item_id, provider_id)
);
CREATE INDEX bank_charges_owner ON bank_charges(user_id, purchased DESC);
