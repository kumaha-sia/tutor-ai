-- +goose Up
-- Voice live slice (docs/bmad/08..10): sessions, transcript segments,
-- provider usage events, recording consent. Audio itself is never stored.
CREATE TABLE consents (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('recording')),
  granted boolean NOT NULL,
  policy_version text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT '',
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_user_kind_idx ON consents(user_id, kind, recorded_at DESC);
CREATE TABLE voice_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL UNIQUE REFERENCES quota_reservations(id),
  capability text NOT NULL DEFAULT 'realtime_conversation',
  provider_key text NOT NULL,
  model text NOT NULL DEFAULT '',
  voice text NOT NULL DEFAULT '',
  prompt_template_version text NOT NULL DEFAULT '',
  setup jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved','active','ended','cutoff','failed','expired')),
  end_reason text NOT NULL DEFAULT '',
  stream_token_hash bytea NOT NULL,
  stream_token_expires_at timestamptz NOT NULL,
  stream_token_used_at timestamptz,
  idempotency_key text,
  started_at timestamptz,
  ended_at timestamptz,
  active_seconds int NOT NULL DEFAULT 0,
  settled_seconds int,
  -- Cost stays an estimate (duration x configured cost/minute) until a
  -- per-token tariff is configured; token counts below are the provider's
  -- own usageMetadata, stored so real cost can be computed/audited later.
  cost_micro_usd bigint NOT NULL DEFAULT 0,
  cost_estimated boolean NOT NULL DEFAULT true,
  input_audio_tokens bigint NOT NULL DEFAULT 0,
  output_audio_tokens bigint NOT NULL DEFAULT 0,
  total_tokens bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX voice_sessions_idem ON voice_sessions(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX voice_sessions_user_idx ON voice_sessions(user_id, created_at DESC);
CREATE INDEX voice_sessions_open_idx ON voice_sessions(status)
  WHERE status IN ('reserved','active');
CREATE TABLE voice_transcript_segments (
  id uuid PRIMARY KEY,
  voice_session_id uuid NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
  speaker text NOT NULL CHECK (speaker IN ('learner','tutor')),
  text text NOT NULL,
  started_offset_ms bigint NOT NULL DEFAULT 0,
  ended_offset_ms bigint NOT NULL DEFAULT 0,
  source text NOT NULL DEFAULT 'provider',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX voice_transcript_session_idx
  ON voice_transcript_segments(voice_session_id, started_offset_ms, created_at);
CREATE TABLE provider_usage_events (
  id uuid PRIMARY KEY,
  voice_session_id uuid NOT NULL REFERENCES voice_sessions(id) ON DELETE CASCADE,
  provider_key text NOT NULL,
  seq int NOT NULL,
  input_audio_tokens bigint NOT NULL DEFAULT 0,
  output_audio_tokens bigint NOT NULL DEFAULT 0,
  total_tokens bigint NOT NULL DEFAULT 0,
  raw jsonb NOT NULL DEFAULT '{}',
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (voice_session_id, seq)
);
-- +goose Down
DROP TABLE IF EXISTS provider_usage_events, voice_transcript_segments,
  voice_sessions, consents CASCADE;
