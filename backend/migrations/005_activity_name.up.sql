ALTER TABLE activities
  ADD COLUMN name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 200),
  ALTER COLUMN saved_place_id DROP NOT NULL;
