-- +goose Up
-- Gelombang 5+6+7 (docs/bmad/20 §8–§10): plans tahunan + bentuk
-- penuh, cancel/uncancel manual grant, ekspor data sekali pakai,
-- activity events untuk progress/history terukur, metadata katalog,
-- lesson start/step, support messages.
ALTER TABLE plans ADD COLUMN tagline text NOT NULL DEFAULT '';
ALTER TABLE plans ADD COLUMN benefits jsonb NOT NULL DEFAULT '[]';
ALTER TABLE plans ADD COLUMN limits jsonb NOT NULL DEFAULT '[]';
ALTER TABLE plans ADD COLUMN recommended boolean NOT NULL DEFAULT false;
-- Strategi harga terkunci: $4.99/bulan, $39.99/tahun, 300 menit
-- voice/bulan premium, ~10 menit free. Benefits hanya yang ditegakkan.
INSERT INTO plans(slug,name,voice_seconds,price_minor,currency,billing_interval,tagline,benefits,limits,recommended) VALUES
('free','Free',600,0,'USD','free','Start learning every day',
 '["Core A1 lessons","10 voice tutor minutes per month","Text tutor messages daily","Placement test and lesson quizzes"]',
 '[{"label":"Voice minutes","value":"10 / month"},{"label":"Text messages","value":"30 / day"},{"label":"Writing feedback","value":"10 / day"},{"label":"Courses","value":"Core courses"}]',false),
('premium','Premium Monthly',18000,499,'USD','month','Full practice, billed monthly',
 '["300 voice tutor minutes per month","Pro tutor modes (Interview, Workplace)","300 text messages per day","100 writing feedback per day"]',
 '[{"label":"Voice minutes","value":"300 / month"},{"label":"Text messages","value":"300 / day"},{"label":"Writing feedback","value":"100 / day"},{"label":"Courses","value":"All courses"}]',false),
('premium-annual','Premium Annual',18000,3999,'USD','year','Best value, billed yearly',
 '["Everything in Premium Monthly","300 voice tutor minutes every month","Pro tutor modes (Interview, Workplace)"]',
 '[{"label":"Voice minutes","value":"300 / month"},{"label":"Text messages","value":"300 / day"},{"label":"Writing feedback","value":"100 / day"},{"label":"Courses","value":"All courses"}]',true)
ON CONFLICT (slug) DO UPDATE SET
  tagline=EXCLUDED.tagline, benefits=EXCLUDED.benefits,
  limits=EXCLUDED.limits, recommended=EXCLUDED.recommended;
ALTER TABLE entitlements ADD COLUMN cancelled_at timestamptz;
ALTER TABLE entitlements ADD COLUMN cancel_reason text NOT NULL DEFAULT '';
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('auto','manual_grant','app_store','google_play'));
CREATE TABLE export_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','ready','failed')),
  bundle jsonb,
  download_token_hash bytea,
  download_used_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX export_requests_user_idx ON export_requests(user_id, created_at DESC);
CREATE TABLE learning_activity_events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('lesson','assessment','conversation','voice','writing')),
  ref text NOT NULL DEFAULT '',
  title text NOT NULL DEFAULT '',
  duration_seconds int NOT NULL DEFAULT 0,
  score_percent int,
  skill text NOT NULL DEFAULT '',
  xp int NOT NULL DEFAULT 0,
  lesson_slug text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, ref)
);
CREATE INDEX activity_user_idx ON learning_activity_events(user_id, created_at DESC);
CREATE TABLE support_messages (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','answered','closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Metadata katalog (gelombang 7.2): course/lesson bentuk kontrak.
ALTER TABLE courses ADD COLUMN outcome text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN level_from text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN level_to text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN topics jsonb NOT NULL DEFAULT '[]';
ALTER TABLE courses ADD COLUMN skills jsonb NOT NULL DEFAULT '[]';
ALTER TABLE courses ADD COLUMN icon text NOT NULL DEFAULT 'book-outline';
ALTER TABLE courses ADD COLUMN pro_only boolean NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN prerequisites text NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN kind text NOT NULL DEFAULT 'grammar';
ALTER TABLE lessons ADD COLUMN skill text NOT NULL DEFAULT 'grammar';
ALTER TABLE lessons ADD COLUMN duration_minutes int NOT NULL DEFAULT 5;
ALTER TABLE lessons ADD COLUMN xp_reward int NOT NULL DEFAULT 20;
ALTER TABLE lessons ADD COLUMN vocabulary_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE lessons ADD COLUMN pro_only boolean NOT NULL DEFAULT false;
ALTER TABLE lesson_progress ADD COLUMN current_step int NOT NULL DEFAULT 0;
ALTER TABLE lesson_progress ADD COLUMN started_at timestamptz;
CREATE TABLE lesson_blocks (
  slug text NOT NULL,
  lesson_slug text NOT NULL,
  lesson_version int NOT NULL DEFAULT 1,
  kind text NOT NULL CHECK (kind IN ('explanation','dialogue','vocabulary','grammar','audio','video','question','speaking','writing')),
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  vocabulary_id text NOT NULL DEFAULT '',
  exercise_slug text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (slug, lesson_slug, lesson_version)
);
-- Metadata jujur untuk seed A1 yang ada (starter, bukan kurikulum final).
UPDATE courses SET outcome='Greet people, introduce yourself, and handle daily basics.',
  level_from='A1', level_to='A1', topics='["Daily life","Introductions"]',
  skills='["grammar","vocabulary","speaking"]', icon='chatbubbles-outline',
  prerequisites='None. Starter course.'
  WHERE slug='english-a1-foundations' AND outcome='';
UPDATE lessons SET kind='grammar', skill='grammar', duration_minutes=5, xp_reward=20,
  vocabulary_ids='["v-polite"]' WHERE slug='l-a1-greetings';
UPDATE lessons SET kind='speaking', skill='speaking', duration_minutes=6, xp_reward=20,
  vocabulary_ids='["v-confident"]' WHERE slug='l-a1-introduce';
UPDATE lessons SET kind='vocabulary', skill='vocabulary', duration_minutes=5, xp_reward=20,
  vocabulary_ids='["v-schedule"]' WHERE slug='l-a1-numbers';
UPDATE lessons SET kind='vocabulary', skill='vocabulary', duration_minutes=5, xp_reward=20,
  vocabulary_ids='["v-journey"]' WHERE slug='l-a1-family';
UPDATE lessons SET kind='grammar', skill='grammar', duration_minutes=6, xp_reward=20,
  vocabulary_ids='["v-improve","v-schedule"]' WHERE slug='l-a1-routine';
UPDATE lessons SET kind='speaking', skill='speaking', duration_minutes=6, xp_reward=20,
  vocabulary_ids='["v-polite","v-suggest"]' WHERE slug='l-a1-food';
-- +goose Down
DROP TABLE IF EXISTS lesson_blocks, support_messages,
  learning_activity_events, export_requests CASCADE;
ALTER TABLE lesson_progress DROP COLUMN IF EXISTS started_at;
ALTER TABLE lesson_progress DROP COLUMN IF EXISTS current_step;
ALTER TABLE lessons DROP COLUMN IF EXISTS pro_only;
ALTER TABLE lessons DROP COLUMN IF EXISTS vocabulary_ids;
ALTER TABLE lessons DROP COLUMN IF EXISTS xp_reward;
ALTER TABLE lessons DROP COLUMN IF EXISTS duration_minutes;
ALTER TABLE lessons DROP COLUMN IF EXISTS skill;
ALTER TABLE lessons DROP COLUMN IF EXISTS kind;
ALTER TABLE courses DROP COLUMN IF EXISTS prerequisites;
ALTER TABLE courses DROP COLUMN IF EXISTS pro_only;
ALTER TABLE courses DROP COLUMN IF EXISTS icon;
ALTER TABLE courses DROP COLUMN IF EXISTS skills;
ALTER TABLE courses DROP COLUMN IF EXISTS topics;
ALTER TABLE courses DROP COLUMN IF EXISTS level_to;
ALTER TABLE courses DROP COLUMN IF EXISTS level_from;
ALTER TABLE courses DROP COLUMN IF EXISTS outcome;
UPDATE entitlements SET source='manual_grant' WHERE source IN ('app_store','google_play');
ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('auto','manual_grant'));
ALTER TABLE entitlements DROP COLUMN IF EXISTS cancel_reason;
ALTER TABLE entitlements DROP COLUMN IF EXISTS cancelled_at;
DELETE FROM plans WHERE slug='premium-annual';
ALTER TABLE plans DROP COLUMN IF EXISTS recommended;
ALTER TABLE plans DROP COLUMN IF EXISTS limits;
ALTER TABLE plans DROP COLUMN IF EXISTS benefits;
ALTER TABLE plans DROP COLUMN IF EXISTS tagline;
