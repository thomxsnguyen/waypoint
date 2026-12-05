ALTER TABLE bank_charges ADD COLUMN location text NOT NULL DEFAULT '',
  ADD COLUMN channel text NOT NULL DEFAULT '', ADD COLUMN description text NOT NULL DEFAULT '';
-- Re-read provider history once so existing connected cards get merchant details.
ALTER TABLE bank_items ADD COLUMN backfill_details boolean NOT NULL DEFAULT false;
UPDATE bank_items SET backfill_details=true,cursor='',next_sync=now();
