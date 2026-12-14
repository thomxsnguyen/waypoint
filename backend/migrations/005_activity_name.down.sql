-- Refuse rollback if it would discard user-entered activities.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM activities WHERE saved_place_id IS NULL OR name <> '') THEN
    RAISE EXCEPTION 'Preserve custom activities before removing activity names';
  END IF;
END $$;
ALTER TABLE activities ALTER COLUMN saved_place_id SET NOT NULL, DROP COLUMN name;
