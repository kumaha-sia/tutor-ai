-- +goose Up
-- Gateway pembayaran lokal (Midtrans Snap): konfigurasi terenkripsi
-- admin, order/invoice, dan event webhook terverifikasi.
CREATE TABLE payment_gateway_configs (
  provider TEXT PRIMARY KEY,
  environment TEXT NOT NULL DEFAULT 'sandbox'
    CHECK (environment IN ('sandbox','production')),
  enabled BOOLEAN NOT NULL DEFAULT false,
  client_key TEXT NOT NULL DEFAULT '',
  server_key_ciphertext BYTEA,
  server_key_last4 TEXT NOT NULL DEFAULT '',
  signature_secret_ciphertext BYTEA,
  signature_secret_last4 TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO payment_gateway_configs(provider) VALUES ('midtrans')
  ON CONFLICT DO NOTHING;

CREATE TABLE payment_orders (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  plan_slug TEXT NOT NULL REFERENCES plans(slug),
  provider TEXT NOT NULL DEFAULT 'midtrans',
  provider_order_id TEXT NOT NULL UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'IDR',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','expired','cancelled','refunded','partially_refunded')),
  checkout_url TEXT NOT NULL DEFAULT '',
  snap_token TEXT NOT NULL DEFAULT '',
  payment_type TEXT NOT NULL DEFAULT '',
  provider_transaction_id TEXT NOT NULL DEFAULT '',
  entitlement_id UUID REFERENCES entitlements(id),
  refund_amount_minor BIGINT NOT NULL DEFAULT 0,
  paid_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  last_notification JSONB,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_orders_idem_idx ON payment_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX payment_orders_user_idx ON payment_orders(user_id, created_at DESC);
CREATE INDEX payment_orders_status_idx ON payment_orders(status, created_at DESC);

CREATE TABLE payment_webhook_events (
  id UUID PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_order_id TEXT NOT NULL,
  transaction_status TEXT NOT NULL DEFAULT '',
  fraud_status TEXT NOT NULL DEFAULT '',
  payload_hash TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
  CHECK (source IN ('auto','manual_grant','app_store','google_play','midtrans'));

-- +goose Down
DROP TABLE IF EXISTS payment_webhook_events;
DROP TABLE IF EXISTS payment_orders;
DROP TABLE IF EXISTS payment_gateway_configs;
