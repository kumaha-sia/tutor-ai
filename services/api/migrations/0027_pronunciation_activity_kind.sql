-- +goose Up
-- Pronunciation practice records learning activity (history,
-- streak, scored mastery evidence) like lessons and writing do.
ALTER TABLE learning_activity_events DROP CONSTRAINT IF EXISTS learning_activity_events_kind_check;
ALTER TABLE learning_activity_events ADD CONSTRAINT learning_activity_events_kind_check
  CHECK (kind IN ('lesson','assessment','conversation','voice','writing','pronunciation'));

-- +goose Down
DELETE FROM learning_activity_events WHERE kind='pronunciation';
ALTER TABLE learning_activity_events DROP CONSTRAINT IF EXISTS learning_activity_events_kind_check;
ALTER TABLE learning_activity_events ADD CONSTRAINT learning_activity_events_kind_check
  CHECK (kind IN ('lesson','assessment','conversation','voice','writing'));
