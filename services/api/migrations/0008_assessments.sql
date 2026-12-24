-- +goose Up
-- Gelombang 4 (docs/bmad/20 §7): assessment mandiri dinilai
-- deterministik di server; jawaban terbuka dinilai rubrik transparan
-- berlabel, bukan skor AI. Seed 4 tipe + 10 soal starter dari seed
-- demo mobile (konten starter, bukan kurikulum final — keputusan #3).
-- Answer key (correct_index/accepted_answers/pairs/explanation) tidak
-- pernah keluar sebelum submit; matching dikirim left/right terpisah.
CREATE TABLE assessment_types (
  slug text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  duration_minutes int NOT NULL DEFAULT 10,
  skills jsonb NOT NULL DEFAULT '[]',
  affects_path boolean NOT NULL DEFAULT false,
  timed boolean NOT NULL DEFAULT false,
  retake_cooldown_hours int NOT NULL DEFAULT 0,
  retake_policy text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived'))
);
CREATE TABLE assessment_questions (
  slug text NOT NULL,
  version int NOT NULL DEFAULT 1,
  type_slugs text[] NOT NULL DEFAULT '{}',
  kind text NOT NULL CHECK (kind IN ('multiple-choice','fill-in','matching','listening','reading','spoken','writing')),
  skill text NOT NULL,
  prompt text NOT NULL,
  passage text NOT NULL DEFAULT '',
  transcript text NOT NULL DEFAULT '',
  options jsonb NOT NULL DEFAULT '[]',
  correct_index int,
  accepted_answers jsonb NOT NULL DEFAULT '[]',
  pairs jsonb NOT NULL DEFAULT '[]',
  explanation text NOT NULL DEFAULT '',
  points int NOT NULL DEFAULT 10,
  sort_order int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  PRIMARY KEY (slug, version)
);
CREATE TABLE assessment_attempts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type_slug text NOT NULL REFERENCES assessment_types(slug),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','submitted','abandoned')),
  question_slugs jsonb NOT NULL DEFAULT '[]',
  started_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz,
  submitted_at timestamptz,
  submitted_late boolean NOT NULL DEFAULT false,
  score_percent int,
  estimated_level text NOT NULL DEFAULT '',
  skill_scores jsonb NOT NULL DEFAULT '{}',
  result jsonb,
  idempotency_key text,
  submit_idempotency_key text,
  xp_awarded int NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX assessment_attempts_one_active
  ON assessment_attempts(user_id, type_slug) WHERE status='active';
CREATE UNIQUE INDEX assessment_attempts_idem
  ON assessment_attempts(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX assessment_attempts_user_idx
  ON assessment_attempts(user_id, submitted_at DESC);
CREATE TABLE assessment_answers (
  attempt_id uuid NOT NULL REFERENCES assessment_attempts(id) ON DELETE CASCADE,
  question_slug text NOT NULL,
  value text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_id, question_slug)
);
INSERT INTO assessment_types(slug,title,description,duration_minutes,skills,affects_path,timed,retake_cooldown_hours,retake_policy,sort_order) VALUES
('placement','Placement test','Find your starting level and a personal learning path.',12,'["grammar","vocabulary","listening","reading"]',true,true,336,'You can retake after 14 days.',1),
('skill-check','Skill check','A short check of one skill area with feedback.',6,'["grammar","vocabulary"]',false,false,0,'Retake any time.',2),
('lesson-quiz','Lesson quiz','Review questions from your recent lessons.',5,'["vocabulary","grammar"]',false,false,0,'Retake any time.',3),
('periodic-review','Periodic review','Monthly review across skills to update your estimate.',15,'["speaking","listening","reading","writing","grammar"]',true,true,720,'Once per month.',4)
ON CONFLICT (slug) DO NOTHING;
INSERT INTO assessment_questions(slug,type_slugs,kind,skill,prompt,passage,transcript,options,correct_index,accepted_answers,pairs,explanation,points,sort_order) VALUES
('aq1',ARRAY['placement','skill-check','lesson-quiz','periodic-review'],'multiple-choice','grammar','She ___ to work by train every day.','','','["go","goes","going","gone"]',1,'[]','[]','Third person singular present simple: goes.',10,1),
('aq2',ARRAY['placement','skill-check','periodic-review'],'multiple-choice','grammar','I have lived here ___ 2020.','','','["for","from","since","at"]',2,'[]','[]','Use "since" with a starting point in time.',10,2),
('aq3',ARRAY['placement','skill-check','lesson-quiz','periodic-review'],'fill-in','vocabulary','Complete: "The meeting was moved, so please check the new ___." (a plan of times)','','','[]',NULL,'["schedule","timetable"]','[]','A schedule is a plan of times.',10,3),
('aq4',ARRAY['placement','skill-check','lesson-quiz'],'multiple-choice','vocabulary','"Polite" is closest in meaning to…','','','["rude","respectful","quiet","formal only"]',1,'[]','[]','Polite means showing respect and good manners.',10,4),
('aq5',ARRAY['placement','periodic-review'],'listening','listening','Listen to the announcement. Which platform does the train leave from?','','Announcement: The train to Oxford now leaves from platform seven, not platform five. Please move to platform seven.','["Platform five","Platform seven","Platform eleven"]',1,'[]','[]','The announcement changes the platform to seven.',10,5),
('aq6',ARRAY['placement','periodic-review'],'reading','reading','Read the notice. What should visitors do?','Library notice: From Monday, the reading room opens at 8 a.m. Visitors must leave bags at the front desk. Food and drinks are not allowed inside.','','["Arrive after 10 a.m.","Leave bags at the front desk","Bring coffee inside"]',1,'[]','[]','The notice says bags must be left at the front desk.',10,6),
('aq7',ARRAY['placement','skill-check','lesson-quiz','periodic-review'],'matching','vocabulary','Match each word with its meaning.','','','[]',NULL,'[]','[{"left":"deadline","right":"latest finish time"},{"left":"journey","right":"travel from place to place"},{"left":"suggest","right":"offer an idea"}]','Deadline = latest finish time; journey = travel; suggest = offer an idea.',15,7),
('aq8',ARRAY['placement','skill-check','periodic-review'],'multiple-choice','grammar','If I ___ more time, I would travel more.','','','["have","had","will have","has"]',1,'[]','[]','Second conditional: If + past simple, would + verb.',10,8),
('aq9',ARRAY['placement','periodic-review'],'spoken','speaking','Say (or type) 2–3 sentences: What did you do last weekend?','','','[]',NULL,'[]','[]','Rubric: past forms, clear sequence, enough detail.',15,9),
('aq10',ARRAY['placement','periodic-review'],'writing','writing','Write 2–3 sentences: invite a friend to practise English with you this week.','','','[]',NULL,'[]','[]','Rubric: clear invitation, time suggestion, polite tone.',15,10)
ON CONFLICT DO NOTHING;
-- +goose Down
DROP TABLE IF EXISTS assessment_answers, assessment_attempts,
  assessment_questions, assessment_types CASCADE;
