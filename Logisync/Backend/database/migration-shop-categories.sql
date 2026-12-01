-- Seller Shop Categories Migration (PostgreSQL / Neon)
-- Safe to run multiple times (idempotent).
-- Existing parcels retain their original content_category snapshot; changes to users.shop_categories
-- only affect future parcel registrations.

ALTER TABLE users ADD COLUMN IF NOT EXISTS shop_categories JSONB NOT NULL DEFAULT '[]'::jsonb;
