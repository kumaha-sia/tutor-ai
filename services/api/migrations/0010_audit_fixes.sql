-- +goose Up
-- Audit 26/27 fixes (24 Des 2026): cost fences that cannot be zeroed,
-- text-tutor reservations that survive crashes (pending usage rows are
-- the reservation record, reaped if never settled), outbox claiming so
-- concurrent workers cannot double-send, assessment abandon timestamps
-- for retake cooldown, voice tariff pinned at session creation, and
-- idempotency keys for reports/support.
UPDATE provider_configs SET enabled=false
  WHERE enabled AND (cost_per_minute_micro_usd<=0 OR daily_budget_micro_usd<=0);
ALTER TABLE provider_configs ADD CONSTRAINT provider_configs_enabled_fence_check
  CHECK (NOT enabled OR (cost_per_minute_micro_usd>0 AND daily_budget_micro_usd>0));

ALTER TABLE ai_usage_events ADD COLUMN status text NOT NULL DEFAULT 'completed'
  CHECK (status IN ('pending','completed','failed'));
ALTER TABLE ai_usage_events ADD COLUMN reserved_micro_usd bigint NOT NULL DEFAULT 0;
ALTER TABLE ai_usage_events ADD COLUMN spend_date date;
CREATE INDEX ai_usage_pending_idx ON ai_usage_events(status, created_at)
  WHERE status='pending';

ALTER TABLE email_outbox DROP CONSTRAINT IF EXISTS email_outbox_status_check;
ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_status_check
  CHECK (status IN ('queued','sending','sent','failed'));
ALTER TABLE email_outbox ADD COLUMN claimed_at timestamptz;

ALTER TABLE assessment_attempts ADD COLUMN abandoned_at timestamptz;

ALTER TABLE voice_sessions ADD COLUMN cost_per_minute_micro_usd bigint NOT NULL DEFAULT 0;

ALTER TABLE content_reports ADD COLUMN idempotency_key text;
CREATE UNIQUE INDEX content_reports_idem ON content_reports(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
ALTER TABLE support_messages ADD COLUMN idempotency_key text;
CREATE UNIQUE INDEX support_messages_idem ON support_messages(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
-- +goose Down
DROP INDEX IF EXISTS support_messages_idem;
ALTER TABLE support_messages DROP COLUMN IF EXISTS idempotency_key;
DROP INDEX IF EXISTS content_reports_idem;
ALTER TABLE content_reports DROP COLUMN IF EXISTS idempotency_key;
ALTER TABLE voice_sessions DROP COLUMN IF EXISTS cost_per_minute_micro_usd;
ALTER TABLE assessment_attempts DROP COLUMN IF EXISTS abandoned_at;
ALTER TABLE email_outbox DROP COLUMN IF EXISTS claimed_at;
UPDATE email_outbox SET status='queued' WHERE status='sending';
ALTER TABLE email_outbox DROP CONSTRAINT IF EXISTS email_outbox_status_check;
ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_status_check
  CHECK (status IN ('queued','sent','failed'));
DROP INDEX IF EXISTS ai_usage_pending_idx;
ALTER TABLE ai_usage_events DROP COLUMN IF EXISTS spend_date;
ALTER TABLE ai_usage_events DROP COLUMN IF EXISTS reserved_micro_usd;
ALTER TABLE ai_usage_events DROP COLUMN IF EXISTS status;
ALTER TABLE provider_configs DROP CONSTRAINT IF EXISTS provider_configs_enabled_fence_check;
