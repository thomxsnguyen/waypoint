ALTER TABLE bank_items DROP COLUMN backfill_details;
ALTER TABLE bank_charges DROP COLUMN location, DROP COLUMN channel, DROP COLUMN description;
