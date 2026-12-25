-- +goose Up
-- Audit 47/48/50 fixes (26 Des 2026):
-- H1 age gate 16+: tanggal lahir dari register disimpan (nullable:
-- akun lama/adminctl tidak punya; gerbang ditegakkan di register).
ALTER TABLE users ADD COLUMN date_of_birth date;
ALTER TABLE users ADD CONSTRAINT users_date_of_birth_sane
  CHECK (date_of_birth IS NULL OR date_of_birth > DATE '1900-01-01');
-- M2 audit log memuat IP + user-agent aktor.
ALTER TABLE audit_log ADD COLUMN ip_address text NOT NULL DEFAULT '';
ALTER TABLE audit_log ADD COLUMN user_agent text NOT NULL DEFAULT '';
-- H5 grant plan idempotent: Idempotency-Key admin tersimpan unik.
ALTER TABLE entitlements ADD COLUMN grant_idempotency_key text;
CREATE UNIQUE INDEX entitlements_grant_idem_idx
  ON entitlements(grant_idempotency_key)
  WHERE grant_idempotency_key IS NOT NULL;
-- H6 harga IDR: Rp49.000/bulan, Rp399.000/tahun (~hemat 32%).
-- price_minor untuk IDR adalah rupiah utuh (tanpa sen).
-- Hanya baris seed lama USD yang diubah, bukan harga yang sudah
-- diubah operator ke nilai lain.
UPDATE plans SET price_minor=49000, currency='IDR'
  WHERE slug='premium' AND currency='USD' AND price_minor=499;
UPDATE plans SET price_minor=399000, currency='IDR',
    tagline='Billed yearly — save 32% vs monthly'
  WHERE slug='premium-annual' AND currency='USD' AND price_minor=3999;
UPDATE plans SET currency='IDR' WHERE slug='free' AND currency='USD';
-- H7/M16 provider tanpa adapter terkompilasi tidak boleh enabled:
-- reservasi generik pronunciation/TTS mendebit quota tanpa layanan.
UPDATE provider_configs SET enabled=false
  WHERE provider_key IN ('openai_realtime_mini','azure_pronunciation','cartesia_tts');
-- +goose Down
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_date_of_birth_sane;
ALTER TABLE users DROP COLUMN IF EXISTS date_of_birth;
ALTER TABLE audit_log DROP COLUMN IF EXISTS ip_address;
ALTER TABLE audit_log DROP COLUMN IF EXISTS user_agent;
DROP INDEX IF EXISTS entitlements_grant_idem_idx;
ALTER TABLE entitlements DROP COLUMN IF EXISTS grant_idempotency_key;
UPDATE plans SET price_minor=499, currency='USD'
  WHERE slug='premium' AND currency='IDR' AND price_minor=49000;
UPDATE plans SET price_minor=3999, currency='USD',
    tagline='Billed yearly — save 33% vs monthly'
  WHERE slug='premium-annual' AND currency='IDR' AND price_minor=399000;
UPDATE plans SET currency='USD' WHERE slug='free' AND currency='IDR';
