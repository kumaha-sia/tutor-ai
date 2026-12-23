-- +goose Up
CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'learner' CHECK (role IN ('learner','admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoke_reason text
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id) WHERE revoked_at IS NULL;
CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE learner_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  goal text NOT NULL DEFAULT '',
  self_level text NOT NULL DEFAULT '',
  daily_target_minutes int NOT NULL DEFAULT 0,
  timezone text NOT NULL DEFAULT '',
  ui_language text NOT NULL DEFAULT '',
  onboarding_status text NOT NULL DEFAULT 'belum_mulai'
    CHECK (onboarding_status IN ('belum_mulai','sedang','selesai')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE plans (
  slug text PRIMARY KEY,
  name text NOT NULL,
  voice_seconds int NOT NULL CHECK (voice_seconds >= 0),
  price_minor bigint NOT NULL DEFAULT 0,
  currency char(3) NOT NULL DEFAULT 'USD',
  billing_interval text NOT NULL DEFAULT 'free'
);
CREATE TABLE entitlements (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_slug text NOT NULL REFERENCES plans(slug),
  source text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto','manual_grant')),
  reason text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entitlements_user_idx ON entitlements(user_id, starts_at, ends_at);
CREATE TABLE courses (
  slug text NOT NULL, version int NOT NULL,
  title text NOT NULL, level text NOT NULL, description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  PRIMARY KEY (slug, version)
);
CREATE TABLE modules (
  slug text NOT NULL, version int NOT NULL,
  course_slug text NOT NULL, title text NOT NULL, sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, version)
);
CREATE TABLE lessons (
  slug text NOT NULL, version int NOT NULL,
  course_slug text NOT NULL, module_slug text NOT NULL,
  title text NOT NULL, objective text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'A1', sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  PRIMARY KEY (slug, version)
);
-- correct_index/explanation are server-only: never selected into API payloads
-- before an attempt is submitted.
CREATE TABLE exercises (
  slug text NOT NULL, version int NOT NULL,
  lesson_slug text NOT NULL, lesson_version int NOT NULL,
  prompt text NOT NULL, options jsonb NOT NULL,
  correct_index int NOT NULL, explanation text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, version)
);
CREATE TABLE attempts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_slug text NOT NULL, lesson_version int NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','scored')),
  score_percent int,
  answers jsonb,
  xp_awarded int NOT NULL DEFAULT 0,
  idempotency_key text,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz
);
CREATE UNIQUE INDEX attempts_one_active ON attempts(user_id, lesson_slug) WHERE status='active';
CREATE UNIQUE INDEX attempts_idem ON attempts(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE TABLE lesson_progress (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_slug text NOT NULL,
  state text NOT NULL DEFAULT 'sedang' CHECK (state IN ('sedang','selesai')),
  best_score int NOT NULL DEFAULT 0,
  attempts int NOT NULL DEFAULT 0,
  completed_at timestamptz,
  PRIMARY KEY (user_id, lesson_slug)
);
CREATE TABLE xp_ledger (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta int NOT NULL, reason text NOT NULL, ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, reason, ref)
);
CREATE TABLE daily_activity (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  PRIMARY KEY (user_id, activity_date)
);
CREATE TABLE quota_reservations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entitlement_id uuid NOT NULL REFERENCES entitlements(id),
  capability text NOT NULL, provider_key text NOT NULL,
  reserved_seconds int NOT NULL, settled_seconds int,
  est_cost_micro_usd bigint NOT NULL DEFAULT 0,
  spend_date date NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','settled','released','expired','cutoff')),
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE UNIQUE INDEX reservations_one_active ON quota_reservations(user_id) WHERE status='active';
CREATE UNIQUE INDEX reservations_idem ON quota_reservations(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
-- Append-only. Available = grant + release + adjust - reserve within one
-- entitlement; settle is informational (seconds already held by reserve).
CREATE TABLE quota_ledger (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entitlement_id uuid NOT NULL REFERENCES entitlements(id),
  reservation_id uuid REFERENCES quota_reservations(id),
  kind text NOT NULL CHECK (kind IN ('grant','reserve','settle','release','expire','adjust')),
  seconds int NOT NULL,
  idempotency_key text,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX quota_ledger_idem ON quota_ledger(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX quota_ledger_user_idx ON quota_ledger(user_id, created_at);
CREATE TABLE provider_configs (
  capability text NOT NULL, provider_key text NOT NULL,
  priority int NOT NULL DEFAULT 1,
  enabled boolean NOT NULL DEFAULT true,
  model text NOT NULL DEFAULT '', voice text NOT NULL DEFAULT '',
  cost_per_minute_micro_usd bigint NOT NULL DEFAULT 0 CHECK (cost_per_minute_micro_usd >= 0),
  daily_budget_micro_usd bigint NOT NULL DEFAULT 0 CHECK (daily_budget_micro_usd >= 0),
  on_budget_exceeded text NOT NULL DEFAULT 'fallback' CHECK (on_budget_exceeded IN ('fallback','reject')),
  api_key_ciphertext bytea, api_key_last4 text NOT NULL DEFAULT '',
  updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (capability, provider_key)
);
CREATE TABLE provider_daily_spend (
  spend_date date NOT NULL, capability text NOT NULL, provider_key text NOT NULL,
  spent_micro_usd bigint NOT NULL DEFAULT 0,
  reserved_micro_usd bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (spend_date, capability, provider_key)
);
CREATE TABLE webhook_events (
  external_event_id text PRIMARY KEY,
  provider_key text NOT NULL,
  reservation_id uuid,
  seconds int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_log (
  id uuid PRIMARY KEY,
  actor_id uuid, action text NOT NULL, target text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose Down
DROP TABLE IF EXISTS audit_log, webhook_events, provider_daily_spend, provider_configs,
  quota_ledger, quota_reservations, daily_activity, xp_ledger, lesson_progress,
  attempts, exercises, lessons, modules, courses, entitlements, plans,
  learner_profiles, refresh_tokens, auth_sessions, users CASCADE;
