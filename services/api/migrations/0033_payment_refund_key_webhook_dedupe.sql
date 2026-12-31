-- +goose Up
-- Perbaikan audit agency_agents (docs/bmad/83):
--  * refund_key persisten per pengajuan refund admin: retry sesudah
--    timeout gateway memakai key yang sama, gateway menolak refund
--    kedua dengan key itu (sebelumnya key acak per panggilan).
--  * dedupe webhook kanonis (provider+order+status+status_code+
--    fraud_status+transaction_id+nominal gross/refund ternormalisasi),
--    bukan hash raw bytes: replay JSON dengan urutan field berbeda
--    tidak lagi mengakumulasi refund parsial dobel. status_code dan
--    fraud_status ikut supaya capture challenge -> accept (tuple
--    selebihnya sama) tidak ikut ter-dedupe.
ALTER TABLE payment_orders
  ADD COLUMN refund_key TEXT NOT NULL DEFAULT '',
  ADD COLUMN refund_key_amount_minor BIGINT NOT NULL DEFAULT 0;

ALTER TABLE payment_webhook_events
  ADD COLUMN dedupe_key TEXT NOT NULL DEFAULT '';

-- Backfill baris lama dari payload tersimpan dengan format tuple yang
-- sama persis dengan webhookDedupeKey di payment.go (pemisah chr(31),
-- nominal "49000.00" -> "49000" bila fraksinya nol).
UPDATE payment_webhook_events SET dedupe_key =
  provider || chr(31) || provider_order_id || chr(31) ||
  transaction_status || chr(31) ||
  COALESCE(payload->>'status_code','') || chr(31) ||
  fraud_status || chr(31) ||
  COALESCE(payload->>'transaction_id','') || chr(31) ||
  CASE WHEN COALESCE(payload->>'gross_amount','') ~ '^[0-9]+(\.0{1,2})?$'
       THEN split_part(payload->>'gross_amount','.',1)::bigint::text
       ELSE COALESCE(payload->>'gross_amount','') END || chr(31) ||
  CASE WHEN COALESCE(payload->>'refund_amount','') ~ '^[0-9]+(\.0{1,2})?$'
       THEN split_part(payload->>'refund_amount','.',1)::bigint::text
       ELSE COALESCE(payload->>'refund_amount','') END;

-- Duplikat kanonis lama (replay urutan field beda yang terlanjur
-- tercatat dua kali) dipertahankan sebagai riwayat: baris pertama
-- memegang dedupe_key, sisanya diberi sufiks legacy supaya indeks
-- unik bisa dibuat tanpa menghapus event.
UPDATE payment_webhook_events e SET dedupe_key = e.dedupe_key || chr(31) || 'legacy:' || e.id::text
WHERE e.id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY dedupe_key ORDER BY created_at, id) AS rn
    FROM payment_webhook_events WHERE dedupe_key <> ''
  ) d WHERE d.rn > 1
);

CREATE UNIQUE INDEX payment_webhook_events_dedupe_idx
  ON payment_webhook_events(dedupe_key) WHERE dedupe_key <> '';

-- +goose Down
DROP INDEX IF EXISTS payment_webhook_events_dedupe_idx;
ALTER TABLE payment_webhook_events DROP COLUMN IF EXISTS dedupe_key;
ALTER TABLE payment_orders
  DROP COLUMN IF EXISTS refund_key_amount_minor,
  DROP COLUMN IF EXISTS refund_key;
