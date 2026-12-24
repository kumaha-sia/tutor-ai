-- +goose Up
-- Gelombang 3 (docs/bmad/20 §6): percakapan teks tutor + writing
-- feedback lewat kemampuan provider text_generation/gemini_text di
-- provider_configs yang sama (key terenkripsi admin, pagar biaya
-- harian; cost_per_minute dibaca sebagai estimasi per request).
CREATE TABLE text_conversations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode_slug text NOT NULL DEFAULT '',
  scenario_slug text NOT NULL DEFAULT '',
  setup jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  summary text NOT NULL DEFAULT '',
  xp_awarded int NOT NULL DEFAULT 0,
  idempotency_key text,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX text_conversations_idem ON text_conversations(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX text_conversations_user_idx ON text_conversations(user_id, started_at DESC);
CREATE TABLE text_messages (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES text_conversations(id) ON DELETE CASCADE,
  speaker text NOT NULL CHECK (speaker IN ('learner','tutor')),
  text text NOT NULL,
  correction text NOT NULL DEFAULT '',
  explanation text NOT NULL DEFAULT '',
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX text_messages_idem ON text_messages(conversation_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX text_messages_conv_idx ON text_messages(conversation_id, created_at);
-- Token usage asli dari respons provider untuk rekonsiliasi biaya;
-- est_cost adalah estimasi per request dari konfigurasi admin.
CREATE TABLE ai_usage_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability text NOT NULL,
  provider_key text NOT NULL,
  model text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'text_message'
    CHECK (kind IN ('text_message','writing_feedback')),
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  est_cost_micro_usd bigint NOT NULL DEFAULT 0,
  idempotency_key text,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ai_usage_idem ON ai_usage_events(user_id, kind, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX ai_usage_user_day_idx ON ai_usage_events(user_id, kind, created_at);
-- Consent pemrosesan AI (teks ke provider) di samping recording.
ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_kind_check;
ALTER TABLE consents ADD CONSTRAINT consents_kind_check
  CHECK (kind IN ('recording','ai_processing'));
-- Provider teks: key dimasukkan admin lewat jalur api-key yang sama;
-- tanpa key endpoint menolak jujur 503. Estimasi $0.002/request,
-- pagar harian $5 konservatif, reject saat habis.
INSERT INTO provider_configs(capability,provider_key,priority,model,voice,
  cost_per_minute_micro_usd,daily_budget_micro_usd,on_budget_exceeded)
VALUES ('text_generation','gemini_text',1,'gemini-2.5-flash','',2000,5000000,'reject')
ON CONFLICT DO NOTHING;
-- +goose Down
DELETE FROM provider_configs WHERE capability='text_generation' AND provider_key='gemini_text';
DELETE FROM consents WHERE kind='ai_processing';
ALTER TABLE consents DROP CONSTRAINT IF EXISTS consents_kind_check;
ALTER TABLE consents ADD CONSTRAINT consents_kind_check CHECK (kind IN ('recording'));
DROP TABLE IF EXISTS ai_usage_events, text_messages, text_conversations CASCADE;
