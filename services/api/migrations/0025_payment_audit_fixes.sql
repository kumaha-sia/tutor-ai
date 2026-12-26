-- +goose Up
-- Perbaikan audit payment/admin:
--  * status 'refund_requested': refund admin tercatat (teraudit) dan
--    tidak bisa diajukan dobel selagi menunggu webhook gateway.
--  * segment entitlement per order: perpanjangan mencatat periode
--    yang ditambahkan order ini + keadaan entitlement sebelumnya,
--    supaya refund penuh hanya mengurangi periode order itu dan
--    grant manual sebelumnya tidak ikut tercabut.
--  * copy plan jujur A1–C1 (kurikulum A1–C1 sudah ada; bukan lagi
--    "Starter A1 course").
ALTER TABLE payment_orders DROP CONSTRAINT IF EXISTS payment_orders_status_check;
ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_status_check
  CHECK (status IN ('pending','paid','failed','expired','cancelled',
                    'refund_requested','refunded','partially_refunded'));
ALTER TABLE payment_orders
  ADD COLUMN refund_requested_at TIMESTAMPTZ,
  ADD COLUMN refund_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN entitlement_period_starts_at TIMESTAMPTZ,
  ADD COLUMN entitlement_period_ends_at TIMESTAMPTZ,
  ADD COLUMN entitlement_prev_ends_at TIMESTAMPTZ,
  ADD COLUMN entitlement_prev_plan_slug TEXT,
  ADD COLUMN entitlement_prev_source TEXT,
  ADD COLUMN entitlement_prev_cancelled_at TIMESTAMPTZ;
CREATE INDEX payment_orders_paid_at_idx ON payment_orders(paid_at)
  WHERE paid_at IS NOT NULL;

UPDATE plans SET
  benefits=replace(replace(benefits::text,
    'Starter A1 course (6 lessons)', 'All A1–C1 courses'),
    'Starter A1 course', 'All A1–C1 courses')::jsonb,
  limits=replace(limits::text,
    'Starter A1 course', 'All A1–C1 courses')::jsonb
  WHERE benefits::text LIKE '%Starter A1 course%'
     OR limits::text LIKE '%Starter A1 course%';

-- +goose Down
UPDATE plans SET
  benefits=replace(benefits::text,
    'All A1–C1 courses', 'Starter A1 course')::jsonb,
  limits=replace(limits::text,
    'All A1–C1 courses', 'Starter A1 course')::jsonb
  WHERE benefits::text LIKE '%All A1–C1 courses%'
     OR limits::text LIKE '%All A1–C1 courses%';
DROP INDEX IF EXISTS payment_orders_paid_at_idx;
ALTER TABLE payment_orders
  DROP COLUMN IF EXISTS entitlement_prev_cancelled_at,
  DROP COLUMN IF EXISTS entitlement_prev_source,
  DROP COLUMN IF EXISTS entitlement_prev_plan_slug,
  DROP COLUMN IF EXISTS entitlement_prev_ends_at,
  DROP COLUMN IF EXISTS entitlement_period_ends_at,
  DROP COLUMN IF EXISTS entitlement_period_starts_at,
  DROP COLUMN IF EXISTS refund_reason,
  DROP COLUMN IF EXISTS refund_requested_at;
UPDATE payment_orders SET status='paid' WHERE status='refund_requested';
ALTER TABLE payment_orders DROP CONSTRAINT IF EXISTS payment_orders_status_check;
ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_status_check
  CHECK (status IN ('pending','paid','failed','expired','cancelled',
                    'refunded','partially_refunded'));
