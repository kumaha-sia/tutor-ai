-- +goose Up
-- Q34-S1: jawaban lesson yang sedang berjalan tersimpan di server
-- (bukan hanya draft lokal), supaya konteks browser/perangkat baru
-- memulihkan jawaban terpilih, sama seperti assessment.
ALTER TABLE lesson_progress
  ADD COLUMN draft_answers jsonb NOT NULL DEFAULT '{}'::jsonb;
-- +goose Down
ALTER TABLE lesson_progress DROP COLUMN IF EXISTS draft_answers;
