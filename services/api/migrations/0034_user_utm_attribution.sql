-- +goose Up
-- Atribusi UTM first-touch (brief top-of-funnel 1 Jan 2027, doc 84):
-- landing /landing/ menangkap utm_source/medium/campaign pertama,
-- learner mengirimnya saat register, server menyimpan di user.
-- Kosong = daftar langsung/tanpa kampanye (termasuk semua user lama
-- dan pendaftaran native yang belum punya jalur atribusi).
ALTER TABLE users
  ADD COLUMN utm_source TEXT NOT NULL DEFAULT '',
  ADD COLUMN utm_medium TEXT NOT NULL DEFAULT '',
  ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT '';

-- Pola token yang sama dengan cleanAttribution di auth.go dan klien:
-- pertahanan kedua agar teks bebas/PII tidak pernah tersimpan di sini.
ALTER TABLE users
  ADD CONSTRAINT users_utm_source_token
    CHECK (utm_source = '' OR utm_source ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  ADD CONSTRAINT users_utm_medium_token
    CHECK (utm_medium = '' OR utm_medium ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  ADD CONSTRAINT users_utm_campaign_token
    CHECK (utm_campaign = '' OR utm_campaign ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$');

-- +goose Down
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_utm_campaign_token,
  DROP CONSTRAINT IF EXISTS users_utm_medium_token,
  DROP CONSTRAINT IF EXISTS users_utm_source_token,
  DROP COLUMN IF EXISTS utm_campaign,
  DROP COLUMN IF EXISTS utm_medium,
  DROP COLUMN IF EXISTS utm_source;
