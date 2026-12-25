-- +goose Up
-- PF10-T1: the writing editor existed but no published lesson had
-- kind='writing', so Writing was unreachable in the real catalogue
-- (only the demo seed had writing lessons). Add one real A1 writing
-- lesson at the end of the starter path (sort_order 7, after
-- l-a1-food) with its writing block/prompt. Seed carries the same
-- rows for fresh installs; both are idempotent.
INSERT INTO lessons(slug,version,course_slug,module_slug,title,objective,level,sort_order,
  kind,skill,duration_minutes,xp_reward,vocabulary_ids)
VALUES('l-a1-write-day',1,'english-a1-foundations','m-a1-daily','Write about your day',
  'Write simple sentences about your daily routine.','A1',7,
  'writing','writing',8,20,'[]')
ON CONFLICT (slug,version) DO NOTHING;
INSERT INTO lesson_blocks(slug,lesson_slug,lesson_version,kind,title,body,sort_order)
VALUES('b-write-day','l-a1-write-day',1,'writing','Your writing task',
  'Write 40–60 words about your day. What time do you get up? What do you do in the morning, in the afternoon, and in the evening? Use simple sentences, for example: “I get up at six. I eat breakfast with my family.”',1)
ON CONFLICT (slug,lesson_slug,lesson_version) DO NOTHING;
-- Course metadata must name the skill the path now teaches. Only the
-- known seed values are replaced, never admin-edited text.
UPDATE courses SET skills='["grammar","vocabulary","speaking","writing"]'
  WHERE slug='english-a1-foundations'
  AND skills='["grammar","vocabulary","speaking"]';
UPDATE courses SET
  description='Start from zero: greetings, introductions, numbers, family, daily routines, ordering food, and writing about your day — short lessons with instant feedback.'
  WHERE slug='english-a1-foundations'
  AND description='Start from zero: greetings, introductions, numbers, family, daily routines, and ordering food — short lessons with instant feedback.';
-- +goose Down
DELETE FROM lesson_blocks WHERE slug='b-write-day' AND lesson_slug='l-a1-write-day';
DELETE FROM lessons WHERE slug='l-a1-write-day' AND version=1;
UPDATE courses SET skills='["grammar","vocabulary","speaking"]'
  WHERE slug='english-a1-foundations'
  AND skills='["grammar","vocabulary","speaking","writing"]';
UPDATE courses SET
  description='Start from zero: greetings, introductions, numbers, family, daily routines, and ordering food — short lessons with instant feedback.'
  WHERE slug='english-a1-foundations'
  AND description='Start from zero: greetings, introductions, numbers, family, daily routines, ordering food, and writing about your day — short lessons with instant feedback.';
