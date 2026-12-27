-- +goose Up
-- MFA admin TOTP (toggle oleh admin sendiri, default off untuk
-- semua): secret terenkripsi AES-GCM (master key), pending enroll
-- 10 menit, anti-replay last_counter, lockout gagal di DB.
-- Recovery codes hanya tersimpan sebagai hash HMAC, sekali tampil.
CREATE TABLE admin_mfa (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_ciphertext bytea,
  pending_secret_ciphertext bytea,
  pending_expires_at timestamptz,
  enabled_at timestamptz,
  last_counter bigint,
  failed_attempts int NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mfa_recovery_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash bytea NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mfa_recovery_codes_user_idx
  ON mfa_recovery_codes(user_id) WHERE used_at IS NULL;
-- Step-up per sesi: login tetap terbit sesi; endpoint admin menolak
-- sesi yang belum terverifikasi MFA bila MFA admin itu aktif.
ALTER TABLE auth_sessions ADD COLUMN mfa_verified_at timestamptz;

-- +goose Down
ALTER TABLE auth_sessions DROP COLUMN IF EXISTS mfa_verified_at;
DROP TABLE IF EXISTS mfa_recovery_codes;
DROP TABLE IF EXISTS admin_mfa;
