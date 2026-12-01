-- Parcel Archive Management Migration (PostgreSQL / Neon)
-- Safe to run multiple times (idempotent).
-- Archiving never deletes parcel data, submitted videos, verification records, or parcel history.

ALTER TABLE parcels ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS archived_by_name VARCHAR(100);

CREATE INDEX IF NOT EXISTS idx_parcels_is_archived ON parcels(is_archived, archived_at DESC);
