-- +goose Up
-- Indeks pendukung alert admin (docs/bmad/78): query sinyal
-- overview memindai audit_log per action+jendela, webhook per
-- waktu, dan ai_usage per status+waktu.
CREATE INDEX IF NOT EXISTS audit_log_action_created_idx
  ON audit_log(action, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_webhook_events_created_idx
  ON payment_webhook_events(created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_status_created_idx
  ON ai_usage_events(status, created_at DESC);

-- +goose Down
DROP INDEX IF EXISTS ai_usage_status_created_idx;
DROP INDEX IF EXISTS payment_webhook_events_created_idx;
DROP INDEX IF EXISTS audit_log_action_created_idx;
