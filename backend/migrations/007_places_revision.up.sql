-- A timing edit must not spend a full set of Place Details lookups.
ALTER TABLE trips ADD COLUMN places_revision bigint NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION shared_data_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE trips SET live_revision = live_revision + 1,
        places_revision = places_revision + CASE WHEN TG_TABLE_NAME = 'saved_places' THEN 1 ELSE 0 END
        WHERE id = coalesce(NEW.trip_id, OLD.trip_id);
    RETURN NULL;
END $$;
