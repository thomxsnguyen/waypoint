ALTER TABLE trips
  ADD COLUMN organizer_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN organizer jsonb NOT NULL DEFAULT '{"budget":0,"expenses":[],"reservations":[],"packing":[],"destinations":[]}';
