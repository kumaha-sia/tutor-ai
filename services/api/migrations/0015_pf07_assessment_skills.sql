-- +goose Up
-- PF07-R: skills metadata must match the questions actually served.
-- Placement includes spoken (aq9) + writing (aq10); periodic review
-- includes vocabulary (aq3 fill-in, aq7 matching). Instructions were
-- understating what the learner would face.
UPDATE assessment_types
SET skills = '["grammar","vocabulary","listening","reading","speaking","writing"]'
WHERE slug = 'placement';
UPDATE assessment_types
SET skills = '["speaking","listening","reading","writing","grammar","vocabulary"]'
WHERE slug = 'periodic-review';
-- +goose Down
UPDATE assessment_types
SET skills = '["grammar","vocabulary","listening","reading"]'
WHERE slug = 'placement';
UPDATE assessment_types
SET skills = '["speaking","listening","reading","writing","grammar"]'
WHERE slug = 'periodic-review';
