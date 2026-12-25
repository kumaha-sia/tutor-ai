-- +goose Up
-- Adaptive engine + SRS (docs/bmad/52): jadwal review kosakata
-- per pengguna (SM-2 variant, grade 0-3) dan riwayat review-nya.
-- Deck = saved_vocabulary; baris review dibuat saat kata disimpan
-- (atau backfill di bawah untuk kata yang sudah tersimpan) dan
-- dihapus saat kata di-unsave. due_at awal = saved_at: kata yang
-- disimpan tapi belum pernah di-review memang jatuh tempo.
CREATE TABLE vocabulary_reviews (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vocabulary_id text NOT NULL REFERENCES vocabulary_items(id) ON DELETE CASCADE,
  repetitions int NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
  lapses int NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  ease_factor double precision NOT NULL DEFAULT 2.5
    CHECK (ease_factor >= 1.3 AND ease_factor <= 2.8),
  interval_days int NOT NULL DEFAULT 0 CHECK (interval_days >= 0),
  due_at timestamptz NOT NULL DEFAULT now(),
  last_grade int CHECK (last_grade IS NULL OR (last_grade >= 0 AND last_grade <= 3)),
  last_reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vocabulary_id)
);
CREATE INDEX vocabulary_reviews_due_idx ON vocabulary_reviews(user_id, due_at);
-- Riwayat tiap review: bukti performa nyata untuk mastery
-- vocabulary + audit jadwal. idempotency_key membuat POST review
-- yang di-retry tidak menggeser jadwal dua kali.
CREATE TABLE vocabulary_review_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vocabulary_id text NOT NULL REFERENCES vocabulary_items(id) ON DELETE CASCADE,
  grade int NOT NULL CHECK (grade >= 0 AND grade <= 3),
  interval_days_after int NOT NULL CHECK (interval_days_after >= 0),
  due_at_after timestamptz NOT NULL,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vocabulary_review_events_user_idx
  ON vocabulary_review_events(user_id, created_at);
CREATE UNIQUE INDEX vocabulary_review_events_idem_idx
  ON vocabulary_review_events(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
INSERT INTO vocabulary_reviews(user_id, vocabulary_id, due_at, created_at, updated_at)
SELECT user_id, vocabulary_id, saved_at, saved_at, saved_at
FROM saved_vocabulary
ON CONFLICT DO NOTHING;
-- +goose Down
DROP TABLE IF EXISTS vocabulary_review_events;
DROP TABLE IF EXISTS vocabulary_reviews;
