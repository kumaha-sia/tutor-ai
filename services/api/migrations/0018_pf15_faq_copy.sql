-- +goose Up
-- PF15: FAQ copy names the plan Premium (not Pro) and says voice
-- minutes (the metered thing), matching Plans/Usage. Only the
-- known seed values are replaced.
UPDATE faqs SET question='How do I cancel Premium?',
  answer='Profile → Subscription → Cancel subscription. You keep Premium until the end of the current period; there is no automatic renewal charge while checkout is not yet available.'
  WHERE slug='f5' AND question='How do I cancel Pro?';
UPDATE faqs SET question='What happens when I reach my voice minutes?',
  answer='Lessons, reviews, and saved words stay available. Voice minutes refill on the reset date shown in Usage and quota; text and writing limits reset daily.'
  WHERE slug='f6' AND question='What happens when I reach my tutor minutes?';
-- +goose Down
UPDATE faqs SET question='How do I cancel Pro?',
  answer='Profile → Subscription → Cancel. You keep Pro until the end of the current period; there is no automatic renewal charge while checkout is not yet available.'
  WHERE slug='f5' AND question='How do I cancel Premium?';
UPDATE faqs SET question='What happens when I reach my tutor minutes?',
  answer='Text lessons and reviews stay available. Tutor minutes reset on the date shown in Usage.'
  WHERE slug='f6' AND question='What happens when I reach my voice minutes?';
