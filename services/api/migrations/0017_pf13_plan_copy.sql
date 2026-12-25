-- +goose Up
-- PF13: plan copy honesty. The annual card showed the "Best value"
-- badge AND the tagline "Best value, billed yearly" (same words
-- twice); benefits said "Pro tutor modes" while the plan is named
-- Premium. Only the known seed values are replaced.
UPDATE plans SET tagline='Billed yearly — save 33% vs monthly'
  WHERE slug='premium-annual' AND tagline='Best value, billed yearly';
UPDATE plans SET benefits=replace(benefits::text,
    'Pro tutor modes (Interview, Workplace)',
    'Premium tutor modes (Interview, Workplace)')::jsonb
  WHERE benefits::text LIKE '%Pro tutor modes%';
-- +goose Down
UPDATE plans SET tagline='Best value, billed yearly'
  WHERE slug='premium-annual' AND tagline='Billed yearly — save 33% vs monthly';
UPDATE plans SET benefits=replace(benefits::text,
    'Premium tutor modes (Interview, Workplace)',
    'Pro tutor modes (Interview, Workplace)')::jsonb
  WHERE benefits::text LIKE '%Premium tutor modes%';
