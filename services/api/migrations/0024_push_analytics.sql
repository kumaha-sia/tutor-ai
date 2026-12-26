-- +goose Up
-- Push notifikasi + analitik produk (docs/bmad/63-64).
-- Token perangkat hanya tersimpan terenkripsi (AES-GCM master key)
-- + hash unik untuk dedupe/pindah pemilik + last4 untuk audit;
-- token mentah tidak pernah keluar lagi lewat API/admin/export.
CREATE TABLE push_devices (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES auth_sessions(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('expo','fcm')),
  platform text NOT NULL CHECK (platform IN ('ios','android')),
  token_ciphertext bytea NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  token_last4 text NOT NULL,
  permission text NOT NULL DEFAULT 'granted'
    CHECK (permission IN ('granted','denied','undetermined')),
  device_name text NOT NULL DEFAULT '',
  app_version text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','revoked','invalid')),
  revoked_at timestamptz,
  invalid_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_devices_user_idx ON push_devices(user_id, status, last_seen_at DESC);
CREATE INDEX push_devices_session_idx ON push_devices(session_id) WHERE session_id IS NOT NULL;

-- Inbox: kind baru streak/review/payment + dedupe key per pengguna
-- (reminder/streak/review sekali per hari lokal, payment per order).
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('reminder','recommendation','subscription','product','streak','review','payment'));
ALTER TABLE notifications ADD COLUMN dedupe_key text;
CREATE UNIQUE INDEX notifications_dedupe_idx
  ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Outbox delivery push: satu baris per notifikasi x perangkat,
-- claim SKIP LOCKED, retry backoff maks 5 attempt, ticket/receipt
-- provider dicatat apa adanya (skipped = tidak pernah diklaim terkirim).
CREATE TABLE push_deliveries (
  id uuid PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('expo','fcm')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','sent','failed','skipped')),
  skip_reason text NOT NULL DEFAULT '',
  dedupe_key text NOT NULL UNIQUE,
  attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  provider_ticket_id text NOT NULL DEFAULT '',
  receipt_status text NOT NULL DEFAULT ''
    CHECK (receipt_status IN ('','pending','ok','error')),
  receipt_checked_at timestamptz,
  last_error text NOT NULL DEFAULT '',
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_deliveries_due_idx ON push_deliveries(status, next_attempt_at);
CREATE INDEX push_deliveries_user_idx ON push_deliveries(user_id, created_at DESC);
CREATE INDEX push_deliveries_receipt_idx ON push_deliveries(receipt_status, sent_at)
  WHERE receipt_status = 'pending';

-- Analitik produk privacy-respecting: allowlist nama event di DB
-- juga (bukan hanya handler), idempotency per pengguna, properties
-- jsonb terbatas yang divalidasi handler (tanpa PII/teks bebas).
CREATE TABLE analytics_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_name text NOT NULL CHECK (event_name IN (
    'app_opened','onboarding_started','onboarding_completed',
    'lesson_started','lesson_completed','voice_started','voice_completed',
    'paywall_viewed','checkout_started','premium_activated',
    'review_completed','notification_opened')),
  idempotency_key text NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX analytics_events_name_idx ON analytics_events(event_name, created_at DESC);
CREATE INDEX analytics_events_user_idx ON analytics_events(user_id, created_at DESC);

-- Waktu selesai onboarding yang sebenarnya (funnel jujur). Baris lama
-- yang sudah 'selesai' dibiarkan NULL: waktunya tidak diketahui dan
-- tidak dikarang dari updated_at; funnel membaca status ATAU kolom ini.
ALTER TABLE learner_profiles ADD COLUMN onboarding_completed_at timestamptz;

-- Provider push: seed disabled. expo_push tidak butuh key (access
-- token opsional); fcm model = Firebase project id (placeholder
-- sampai admin mengganti + memasukkan service-account JSON sebagai
-- api key terenkripsi). cost 1 micro-USD/pesan, pagar $1/hari, reject.
INSERT INTO provider_configs(capability,provider_key,priority,model,voice,
  cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded,enabled)
VALUES
  ('push_notifications','expo_push',1,'expo-push','',1,1000000,'reject',false),
  ('push_notifications','fcm',2,'firebase-project','',1,1000000,'reject',false)
ON CONFLICT DO NOTHING;

-- +goose Down
DELETE FROM provider_configs WHERE capability='push_notifications';
ALTER TABLE learner_profiles DROP COLUMN IF EXISTS onboarding_completed_at;
DROP TABLE IF EXISTS analytics_events;
DROP TABLE IF EXISTS push_deliveries;
DROP INDEX IF EXISTS notifications_dedupe_idx;
ALTER TABLE notifications DROP COLUMN IF EXISTS dedupe_key;
DELETE FROM notifications WHERE kind IN ('streak','review','payment');
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('reminder','recommendation','subscription','product'));
DROP TABLE IF EXISTS push_devices;
