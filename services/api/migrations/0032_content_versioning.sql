-- +goose Up
-- SECURITY_GATE item 20 (docs/bmad/82): konten kurikulum published
-- berversi dan immutable. Sebelum migrasi ini importer menimpa baris
-- versi 1 di tempat (ON CONFLICT DO UPDATE), jadi edit konten mengubah
-- soal/kunci yang sedang dikerjakan learner tanpa jejak versi.
--
-- Sesudah migrasi ini:
-- - setiap impor yang hash-nya berubah menulis versi baru untuk
--   course/module/lesson/block/exercise/vocabulary/pronunciation/
--   assessment type+question, versi lama diarsipkan (status saja);
-- - curriculum_imports menyimpan snapshot dokumen + nomor versi dan
--   append-only (trigger menolak UPDATE/DELETE);
-- - trigger immutable menolak UPDATE kolom konten dan DELETE pada
--   semua tabel konten kurikulum; yang boleh berubah hanya status
--   (published<->archived) dan flag operasional pro_only/icon;
-- - assessment_attempts memaku versi soal (question_versions) supaya
--   attempt aktif/review dinilai dengan kunci versi yang dilihat
--   learner, bukan versi terbaru.
ALTER TABLE curriculum_imports
  ADD COLUMN version int NOT NULL DEFAULT 1,
  ADD COLUMN document jsonb;
ALTER TABLE assessment_attempts
  ADD COLUMN question_versions jsonb NOT NULL DEFAULT '{}';
ALTER TABLE modules
  ADD COLUMN status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft','published','archived'));
ALTER TABLE vocabulary_items
  ADD COLUMN version int NOT NULL DEFAULT 1,
  ADD COLUMN status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft','published','archived'));
ALTER TABLE pronunciation_phrases
  ADD COLUMN version int NOT NULL DEFAULT 1;
ALTER TABLE assessment_types
  ADD COLUMN version int NOT NULL DEFAULT 1;

-- PK (slug) -> (slug, version): FK lama yang menunjuk PK tunggal
-- dilepas; referensi learner (saved_vocabulary, vocabulary_reviews,
-- assessment_attempts.type_slug) menyimpan slug/id saja dan pembaca
-- memilih versi published terbaru (atau versi terpaku attempt).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname, conrelid::regclass AS tbl
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid IN ('vocabulary_items'::regclass,
                        'assessment_types'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
  FOR c IN
    SELECT conname, conrelid::regclass AS tbl
    FROM pg_constraint
    WHERE contype = 'p'
      AND conrelid IN ('vocabulary_items'::regclass,
                       'pronunciation_phrases'::regclass,
                       'assessment_types'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;
ALTER TABLE vocabulary_items ADD PRIMARY KEY (id, version);
ALTER TABLE pronunciation_phrases ADD PRIMARY KEY (slug, version);
ALTER TABLE assessment_types ADD PRIMARY KEY (slug, version);

-- Tepat satu versi published per slug/id di setiap tabel konten.
CREATE UNIQUE INDEX courses_one_published
  ON courses(slug) WHERE status = 'published';
CREATE UNIQUE INDEX modules_one_published
  ON modules(slug) WHERE status = 'published';
CREATE UNIQUE INDEX lessons_one_published
  ON lessons(slug) WHERE status = 'published';
CREATE UNIQUE INDEX vocabulary_one_published
  ON vocabulary_items(id) WHERE status = 'published';
CREATE UNIQUE INDEX pronunciation_one_published
  ON pronunciation_phrases(slug) WHERE status = 'published';
CREATE UNIQUE INDEX assessment_types_one_published
  ON assessment_types(slug) WHERE status = 'published';
CREATE UNIQUE INDEX assessment_questions_one_published
  ON assessment_questions(slug) WHERE status = 'published';

CREATE OR REPLACE FUNCTION reject_published_content_mutation()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'konten published immutable: DELETE % ditolak (arsipkan lewat status, tulis versi baru)',
      TG_TABLE_NAME USING ERRCODE = 'raise_exception';
  END IF;
  -- Hanya status dan flag operasional pro_only/icon yang boleh
  -- berubah; kolom konten apa pun yang berubah = mutasi diam-diam.
  IF (to_jsonb(OLD) - 'status' - 'pro_only' - 'icon')
     IS DISTINCT FROM
     (to_jsonb(NEW) - 'status' - 'pro_only' - 'icon') THEN
    RAISE EXCEPTION 'konten published immutable: UPDATE kolom konten % ditolak (tulis versi baru)',
      TG_TABLE_NAME USING ERRCODE = 'raise_exception';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION reject_import_history_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'curriculum_imports append-only: % ditolak', TG_OP
    USING ERRCODE = 'raise_exception';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER courses_immutable BEFORE UPDATE OR DELETE ON courses
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER modules_immutable BEFORE UPDATE OR DELETE ON modules
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER lessons_immutable BEFORE UPDATE OR DELETE ON lessons
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER lesson_blocks_immutable BEFORE UPDATE OR DELETE ON lesson_blocks
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER exercises_immutable BEFORE UPDATE OR DELETE ON exercises
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER vocabulary_immutable BEFORE UPDATE OR DELETE ON vocabulary_items
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER pronunciation_immutable BEFORE UPDATE OR DELETE ON pronunciation_phrases
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER assessment_types_immutable BEFORE UPDATE OR DELETE ON assessment_types
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER assessment_questions_immutable BEFORE UPDATE OR DELETE ON assessment_questions
  FOR EACH ROW EXECUTE FUNCTION reject_published_content_mutation();
CREATE TRIGGER curriculum_imports_append_only
  BEFORE UPDATE OR DELETE ON curriculum_imports
  FOR EACH ROW EXECUTE FUNCTION reject_import_history_mutation();

-- +goose Down
-- Down hanya aman sebelum ada versi >1 (PK tunggal tidak bisa
-- menampung riwayat versi); kegagalan di situ disengaja, bukan
-- menghapus riwayat diam-diam.
DROP TRIGGER IF EXISTS curriculum_imports_append_only ON curriculum_imports;
DROP TRIGGER IF EXISTS assessment_questions_immutable ON assessment_questions;
DROP TRIGGER IF EXISTS assessment_types_immutable ON assessment_types;
DROP TRIGGER IF EXISTS pronunciation_immutable ON pronunciation_phrases;
DROP TRIGGER IF EXISTS vocabulary_immutable ON vocabulary_items;
DROP TRIGGER IF EXISTS exercises_immutable ON exercises;
DROP TRIGGER IF EXISTS lesson_blocks_immutable ON lesson_blocks;
DROP TRIGGER IF EXISTS lessons_immutable ON lessons;
DROP TRIGGER IF EXISTS modules_immutable ON modules;
DROP TRIGGER IF EXISTS courses_immutable ON courses;
DROP FUNCTION IF EXISTS reject_import_history_mutation();
DROP FUNCTION IF EXISTS reject_published_content_mutation();
DROP INDEX IF EXISTS assessment_questions_one_published;
DROP INDEX IF EXISTS assessment_types_one_published;
DROP INDEX IF EXISTS pronunciation_one_published;
DROP INDEX IF EXISTS vocabulary_one_published;
DROP INDEX IF EXISTS lessons_one_published;
DROP INDEX IF EXISTS modules_one_published;
DROP INDEX IF EXISTS courses_one_published;
ALTER TABLE assessment_types DROP CONSTRAINT assessment_types_pkey;
ALTER TABLE assessment_types ADD PRIMARY KEY (slug);
ALTER TABLE pronunciation_phrases DROP CONSTRAINT pronunciation_phrases_pkey;
ALTER TABLE pronunciation_phrases ADD PRIMARY KEY (slug);
ALTER TABLE vocabulary_items DROP CONSTRAINT vocabulary_items_pkey;
ALTER TABLE vocabulary_items ADD PRIMARY KEY (id);
ALTER TABLE assessment_types DROP COLUMN version;
ALTER TABLE pronunciation_phrases DROP COLUMN version;
ALTER TABLE vocabulary_items DROP COLUMN status, DROP COLUMN version;
ALTER TABLE modules DROP COLUMN status;
ALTER TABLE assessment_attempts DROP COLUMN question_versions;
ALTER TABLE curriculum_imports DROP COLUMN document, DROP COLUMN version;
