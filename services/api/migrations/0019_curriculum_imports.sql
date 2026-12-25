-- +goose Up
-- Jalur authoring kurikulum terstruktur (docs/bmad/43): konten level
-- ditulis sebagai file JSON content/curriculum/<level>.json,
-- divalidasi ketat, lalu diimpor idempoten ke tabel katalog yang
-- sudah ada (courses/modules/lessons/exercises/lesson_blocks/
-- vocabulary_items/pronunciation_phrases/assessment_*). Tabel ini
-- hanya mencatat riwayat impor per level (hash konten + hitungan)
-- supaya status admin bisa membandingkan file di disk dengan yang
-- terakhir masuk DB; audit tindakannya tetap di audit_log.
CREATE TABLE curriculum_imports (
  id uuid PRIMARY KEY,
  level text NOT NULL CHECK (level IN ('A1','A2','B1','B2','C1')),
  course_slug text NOT NULL,
  source_file text NOT NULL DEFAULT '',
  content_hash text NOT NULL,
  counts jsonb NOT NULL DEFAULT '{}',
  actor_id uuid,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX curriculum_imports_level_idx
  ON curriculum_imports(level, imported_at DESC);
-- +goose Down
DROP TABLE IF EXISTS curriculum_imports;
