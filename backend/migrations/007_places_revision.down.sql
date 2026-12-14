CREATE OR REPLACE FUNCTION shared_data_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE trips SET live_revision = live_revision + 1 WHERE id = coalesce(NEW.trip_id, OLD.trip_id);
    RETURN NULL;
END $$;
ALTER TABLE trips DROP COLUMN places_revision;
