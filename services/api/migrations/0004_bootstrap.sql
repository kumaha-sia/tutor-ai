-- +goose Up
-- Bootstrap slice (audit 2026-12-24): mobile fetchBootstrap called
-- preferences/saved-vocabulary/notifications/history/results/
-- conversations/sessions endpoints that did not exist, so every
-- create-account/login surfaced an "endpoint tidak ditemukan" toast
-- even though sign-in succeeded. These tables back the real
-- endpoints; history/results/conversations derive from existing
-- xp_ledger/attempts/voice_sessions and need no new table.
CREATE TABLE user_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prefs jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE vocabulary_items (
  id text PRIMARY KEY,
  word text NOT NULL,
  part_of_speech text NOT NULL DEFAULT '',
  phonetic text NOT NULL DEFAULT '',
  definition text NOT NULL DEFAULT '',
  example text NOT NULL DEFAULT '',
  translation_id text NOT NULL DEFAULT '',
  related jsonb NOT NULL DEFAULT '[]',
  level text NOT NULL DEFAULT 'A2'
);
CREATE TABLE saved_vocabulary (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vocabulary_id text NOT NULL REFERENCES vocabulary_items(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vocabulary_id)
);
CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'product'
    CHECK (kind IN ('reminder','recommendation','subscription','product')),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);
CREATE TABLE lesson_bookmarks (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_slug text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_slug)
);
CREATE TABLE writing_drafts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_slug text NOT NULL,
  body text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_slug)
);
CREATE TABLE content_reports (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type text NOT NULL DEFAULT 'content',
  target_id text NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Starter vocabulary catalogue (same 8 items the mobile demo seed
-- carried; content production replaces/extends this, it is real
-- served data, not a mock).
INSERT INTO vocabulary_items(id,word,part_of_speech,phonetic,definition,example,translation_id,related,level) VALUES
('v-confident','confident','adjective','/ˈkɒnfɪdənt/','Feeling sure about your abilities.','She felt confident speaking in the meeting.','percaya diri','["confidence","assured","certain"]','B1'),
('v-schedule','schedule','noun / verb','/ˈʃedjuːl/','A plan of times for activities; to arrange a time.','Can we schedule the call for Tuesday?','jadwal / menjadwalkan','["timetable","arrange","deadline"]','A2'),
('v-although','although','conjunction','/ɔːlˈðəʊ/','Used to introduce a contrast.','Although it rained, we enjoyed the trip.','meskipun','["though","even though","despite"]','B1'),
('v-improve','improve','verb','/ɪmˈpruːv/','To become better, or make something better.','Reading every day will improve your vocabulary.','meningkatkan','["progress","develop","enhance"]','A2'),
('v-journey','journey','noun','/ˈdʒɜːni/','Travel from one place to another.','The journey took three hours by train.','perjalanan','["trip","voyage","route"]','A2'),
('v-polite','polite','adjective','/pəˈlaɪt/','Showing good manners and respect.','It is polite to say thank you.','sopan','["courteous","respectful"]','A2'),
('v-deadline','deadline','noun','/ˈdedlaɪn/','The latest time something must be finished.','The report deadline is Friday.','tenggat waktu','["due date","schedule"]','B1'),
('v-suggest','suggest','verb','/səˈdʒest/','To offer an idea for someone to consider.','I suggest we start with the easier task.','menyarankan','["recommend","propose"]','B1')
ON CONFLICT (id) DO NOTHING;
-- +goose Down
DROP TABLE IF EXISTS content_reports, writing_drafts, lesson_bookmarks,
  notifications, saved_vocabulary, vocabulary_items, user_preferences CASCADE;
