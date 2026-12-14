-- The existing trips.user_id remains the only owner.
CREATE TABLE trip_members (
    trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('editor','viewer')),
    display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 50),
    PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX ON trip_members(user_id);

CREATE TABLE trip_invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('editor','viewer')),
    token_hash bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days')
);
CREATE INDEX ON trip_invites(trip_id, expires_at);

-- Keep the same change counters for API, assistant and worker transactions.
ALTER TABLE trips ADD COLUMN live_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE itinerary_days ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE activities ADD COLUMN revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION advance_trip_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.live_revision := OLD.live_revision + 1;
    RETURN NEW;
END $$;
CREATE TRIGGER trip_settings_changed BEFORE UPDATE OF name, destination, start_date, end_date, timezone ON trips
    FOR EACH ROW EXECUTE FUNCTION advance_trip_revision();

CREATE FUNCTION shared_data_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE trips SET live_revision = live_revision + 1 WHERE id = coalesce(NEW.trip_id, OLD.trip_id);
    RETURN NULL;
END $$;
CREATE TRIGGER members_changed AFTER INSERT OR UPDATE OR DELETE ON trip_members
    FOR EACH ROW EXECUTE FUNCTION shared_data_changed();
CREATE TRIGGER places_changed AFTER INSERT OR UPDATE OR DELETE ON saved_places
    FOR EACH ROW EXECUTE FUNCTION shared_data_changed();

CREATE FUNCTION advance_activity_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.revision := OLD.revision + 1;
    RETURN NEW;
END $$;
CREATE TRIGGER activity_changed BEFORE UPDATE ON activities
    FOR EACH ROW EXECUTE FUNCTION advance_activity_revision();

CREATE FUNCTION advance_day_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE itinerary_days SET revision = revision + 1 WHERE id IN (NEW.day_id, OLD.day_id);
    RETURN NULL;
END $$;
CREATE TRIGGER schedule_changed AFTER INSERT OR UPDATE OR DELETE ON activities
    FOR EACH ROW EXECUTE FUNCTION advance_day_revision();
CREATE TRIGGER day_changed AFTER UPDATE OF revision ON itinerary_days
    FOR EACH ROW EXECUTE FUNCTION shared_data_changed();
