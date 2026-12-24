-- +goose Up
-- Gelombang 0+2+7 (docs/bmad/20 §3,§5,§10): profil locale +
-- estimated_level + answers onboarding utuh, verifikasi email,
-- kode sekali pakai ter-hash, outbox email, token reauth.
ALTER TABLE users ADD COLUMN locale text NOT NULL DEFAULT 'id-ID';
ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
ALTER TABLE learner_profiles ADD COLUMN estimated_level text NOT NULL DEFAULT 'Pre-A1';
ALTER TABLE learner_profiles ADD COLUMN answers jsonb NOT NULL DEFAULT '{}';
UPDATE learner_profiles SET estimated_level = self_level
  WHERE self_level IN ('Pre-A1','A1','A2','B1','B2','C1','C2');
-- Kode 6 digit tidak pernah disimpan plaintext: HMAC-SHA256 dengan
-- master key (lihat httpapi/auth_recovery.go). Sekali pakai, batas
-- percobaan, kedaluwarsa; kode baru menghanguskan kode lama sejenis.
CREATE TABLE auth_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('verify','reset')),
  code_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_codes_user_kind_idx ON auth_codes(user_id, kind, created_at DESC);
-- Outbox: payload (termasuk kode) terenkripsi AES-GCM, dihapus
-- sesudah terkirim. Tanpa SMTP terkonfigurasi baris tetap 'queued'
-- dan tidak ada klaim terkirim di mana pun.
CREATE TABLE email_outbox (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  template text NOT NULL,
  payload_ciphertext bytea,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sent','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX email_outbox_due_idx ON email_outbox(status, next_attempt_at);
CREATE TABLE reauth_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose Down
DROP TABLE IF EXISTS reauth_tokens, email_outbox, auth_codes CASCADE;
ALTER TABLE learner_profiles DROP COLUMN IF EXISTS answers;
ALTER TABLE learner_profiles DROP COLUMN IF EXISTS estimated_level;
ALTER TABLE users DROP COLUMN IF EXISTS email_verified_at;
ALTER TABLE users DROP COLUMN IF EXISTS locale;
