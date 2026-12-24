-- +goose Up
-- QA32 S1: consent analytics/marketing adalah kind nyata yang
-- tersimpan (toggle privasi tidak boleh gagal di balik switch ON).
ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_kind_check;
ALTER TABLE consents ADD CONSTRAINT consents_kind_check
  CHECK (kind IN ('recording','ai_processing','analytics','marketing'));
-- +goose Down
ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_kind_check;
ALTER TABLE consents ADD CONSTRAINT consents_kind_check
  CHECK (kind IN ('recording','ai_processing'));
