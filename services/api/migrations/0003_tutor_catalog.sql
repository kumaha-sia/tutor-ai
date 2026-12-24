-- +goose Up
-- Tutor catalogue (docs/bmad/04 §6): modes + scenarios the mobile D1/D2/D4
-- screens read before a voice/text session. Without these rows the API-mode
-- app cannot reach VoiceReady at all (found by screenshot QA, 24 Dec 2026).
-- Scenario rows carry learner-facing content only; the tutor system prompt
-- is built server-side (voiceprovider) and never stored/served here.
CREATE TABLE tutor_modes (
  slug text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT '',
  pro_only boolean NOT NULL DEFAULT false,
  default_scenario_slug text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
CREATE TABLE tutor_scenarios (
  slug text PRIMARY KEY,
  mode_slug text NOT NULL REFERENCES tutor_modes(slug),
  title text NOT NULL,
  context text NOT NULL DEFAULT '',
  learner_role text NOT NULL DEFAULT '',
  tutor_role text NOT NULL DEFAULT '',
  objective text NOT NULL DEFAULT '',
  hints jsonb NOT NULL DEFAULT '[]',
  opening_line text NOT NULL DEFAULT '',
  level text NOT NULL DEFAULT 'B1',
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
CREATE INDEX tutor_scenarios_mode_idx ON tutor_scenarios(mode_slug, sort_order);
-- +goose Down
DROP TABLE IF EXISTS tutor_scenarios, tutor_modes CASCADE;
