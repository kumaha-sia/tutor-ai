-- +goose Up
-- Kind transaksional 'system' (welcome, milestone, export-ready):
-- tidak digerbangi marketing consent / productUpdates (M2 audit
-- push/profile/analitik).
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('reminder','recommendation','subscription','product','streak','review','payment','system'));

-- +goose Down
DELETE FROM notifications WHERE kind='system';
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('reminder','recommendation','subscription','product','streak','review','payment'));
